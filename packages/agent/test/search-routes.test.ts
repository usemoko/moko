import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore, StoredAuthCredential } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import { setWebSourceNetworkForTests } from '../src/routes/web-source'
import { KIMI_CONSOLE_KEY } from './grounded-turns-harness'
import { createTempCredentialStore } from './helpers'
import type { TempCredentialStore } from './helpers'
import { toolReply } from './kimi-turn-helpers'
import { codexAccessToken, readRequestBody } from './openai-codex/helpers'
import {
  SPARK_BRIEF,
  SPARK_DRAFT,
  htmlPage,
  readProject,
  scriptModel,
  send,
  sparkProject,
} from './path-drafting-helpers'

const GUIDE = SPARK_BRIEF.sources[0]!
const HINTS = {
  id: 'hints',
  title: 'Spark join strategy hints',
  url: 'https://spark.apache.org/docs/latest/sql-ref-syntax-qry-select-hints.html',
  kind: 'docs',
  feasible: true,
}
const MADE_UP = {
  id: 'made-up',
  title: 'Joins at scale',
  url: 'https://made-up.example/joins',
  kind: 'blog',
  feasible: true,
}
const BRIEF = { ...SPARK_BRIEF, sources: [GUIDE, HINTS, MADE_UP] }

const WEB: Record<string, () => Response> = {
  [GUIDE.url]: () => htmlPage('Spark SQL Guide'),
  [HINTS.url]: () => htmlPage('Hints'),
}

let temp: TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []
const learnings: LearningStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  setWebSourceNetworkForTests(undefined)
  for (const learning of learnings.splice(0)) learning.close()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

interface ProviderCall {
  url: string
  body: Record<string, any>
}

interface Wire {
  matches: (url: string) => boolean
  reply: (tool: string, args: Record<string, unknown>, hostedSearch: boolean) => Response
}

function sse(frames: string[]): Response {
  return new Response(frames.join(''), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })
}

const event = (name: string, data: Record<string, unknown>): string =>
  `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`

const ANTHROPIC: Wire = {
  matches: (url) => url.split('?')[0] === 'https://api.anthropic.com/v1/messages',
  reply: (tool, args, hostedSearch) => {
    const searched = hostedSearch
      ? [
          event('content_block_start', {
            index: 0,
            content_block: {
              type: 'server_tool_use',
              id: 'srvtoolu_1',
              name: 'web_search',
              input: { query: 'spark join hints' },
            },
          }),
          event('content_block_stop', { index: 0 }),
          event('content_block_start', {
            index: 1,
            content_block: {
              type: 'web_search_tool_result',
              tool_use_id: 'srvtoolu_1',
              content: [
                {
                  type: 'web_search_result',
                  url: HINTS.url,
                  title: HINTS.title,
                  encrypted_content: 'opaque',
                  page_age: 'June 2026',
                },
              ],
            },
          }),
          event('content_block_stop', { index: 1 }),
        ]
      : []
    const index = searched.length / 2
    return sse([
      event('message_start', {
        message: {
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          model: 'claude',
          content: [],
          usage: { input_tokens: 8, output_tokens: 0 },
        },
      }),
      ...searched,
      event('content_block_start', {
        index,
        content_block: { type: 'tool_use', id: 'toolu_1', name: tool, input: {} },
      }),
      event('content_block_delta', {
        index,
        delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) },
      }),
      event('content_block_stop', { index }),
      event('message_delta', {
        delta: { stop_reason: 'tool_use' },
        usage: {
          output_tokens: 4,
          server_tool_use: { web_search_requests: hostedSearch ? 1 : 0 },
        },
      }),
      event('message_stop', {}),
    ])
  },
}

function responsesReply(tool: string, args: Record<string, unknown>, hostedSearch: boolean) {
  const search = {
    type: 'web_search_call',
    id: 'ws_1',
    status: 'completed',
    action: {
      type: 'search',
      query: 'spark join hints',
      sources: [{ type: 'url', url: HINTS.url }],
    },
  }
  const call = {
    type: 'function_call',
    id: 'fc_1',
    call_id: 'call_1',
    name: tool,
    arguments: JSON.stringify(args),
  }
  const index = hostedSearch ? 1 : 0
  return sse([
    event('response.created', { response: { id: 'resp_test', status: 'in_progress' } }),
    ...(hostedSearch
      ? [
          event('response.output_item.added', {
            output_index: 0,
            item: { ...search, status: 'in_progress' },
          }),
          event('response.output_item.done', { output_index: 0, item: search }),
        ]
      : []),
    event('response.output_item.added', {
      output_index: index,
      item: { ...call, arguments: '' },
    }),
    event('response.function_call_arguments.delta', {
      output_index: index,
      item_id: 'fc_1',
      delta: call.arguments,
    }),
    event('response.output_item.done', { output_index: index, item: call }),
    event('response.completed', {
      response: {
        id: 'resp_test',
        status: 'completed',
        output: [...(hostedSearch ? [search] : []), call],
        usage: { input_tokens: 8, output_tokens: 4, total_tokens: 12 },
      },
    }),
  ])
}

const OPENAI: Wire = {
  matches: (url) => url.startsWith('https://api.openai.com/v1/responses'),
  reply: responsesReply,
}

const CODEX: Wire = {
  matches: (url) => url.startsWith('https://chatgpt.com/backend-api/codex/responses'),
  reply: responsesReply,
}

const GEMINI: Wire = {
  matches: (url) => url.startsWith('https://generativelanguage.googleapis.com/'),
  reply: (tool, args, hostedSearch) =>
    new Response(
      `data: ${JSON.stringify({
        responseId: 'gemini_test',
        candidates: [
          {
            content: { role: 'model', parts: [{ functionCall: { name: tool, args } }] },
            finishReason: 'STOP',
            ...(hostedSearch
              ? {
                  groundingMetadata: {
                    webSearchQueries: ['spark join hints'],
                    groundingChunks: [
                      {
                        web: {
                          uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/x',
                          title: 'spark.apache.org',
                        },
                      },
                    ],
                  },
                }
              : {}),
          },
        ],
        usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 4, totalTokenCount: 12 },
      })}\r\n\r\n`,
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    ),
}

async function readBody(init?: RequestInit): Promise<Record<string, any>> {
  return JSON.parse(await readRequestBody(init)) as Record<string, any>
}

function stubProvider(wire: Wire, web: Record<string, () => Response> = WEB): ProviderCall[] {
  const calls: ProviderCall[] = []
  setWebSourceNetworkForTests({
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (target, { signal }) =>
      fetch(target.href, { credentials: 'omit', redirect: 'manual', signal }),
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (!wire.matches(url)) {
        const page = web[url]
        if (page === undefined) throw new TypeError(`fetch failed: ${url}`)
        return page()
      }
      const body = await readBody(init)
      calls.push({ url, body })
      const offered = JSON.stringify(body)
      if (offered.includes('"name":"submit_brief"')) return wire.reply('submit_brief', BRIEF, true)
      if (offered.includes('"name":"draft_graph"'))
        return wire.reply('draft_graph', SPARK_DRAFT, false)
      throw new Error('unscripted provider request')
    }),
  )
  return calls
}

async function accountApp(
  provider: string,
  credential: StoredAuthCredential['credential'],
  model?: string,
) {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential(provider, credential)
  const learning = createLearningStore(':memory:')
  learnings.push(learning)
  const app = createAgentServer({ credentialStore: store, learningStore: learning })
  if (model !== undefined) {
    const status = (await (await app.request('http://127.0.0.1/auth/status')).json()) as {
      accounts: { key: string }[]
    }
    const selected = await send(app, '/auth/selection', {
      provider,
      account: status.accounts[0]!.key,
      model,
    })
    expect(selected.status).toBe(204)
  }
  const project = learning.createProject({
    title: 'PySpark',
    goal: 'Move into data engineering with PySpark',
    path: ['Install Spark'],
    nextStep: 'Install Spark',
  })
  return { app, project }
}

const toolsOf = (call: ProviderCall): unknown[] =>
  (call.body.tools ?? call.body.config?.tools ?? []) as unknown[]

describe('Hosted search on an Anthropic API key', () => {
  it('injects web_search into the research request and grounds the direction as hosted', async () => {
    const { app, project } = await accountApp('anthropic', {
      type: 'api_key',
      key: 'sk-ant-api03-search-route-test',
    })
    const calls = stubProvider(ANTHROPIC)

    const response = await send(app, `/projects/${project.id}/direction/draft`, {})
    expect(response.status).toBe(200)

    const [research, draft] = calls
    expect(toolsOf(research!)).toContainEqual(
      expect.objectContaining({ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }),
    )
    expect(JSON.stringify(toolsOf(draft!))).not.toContain('web_search')
    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal.grounding).toBe('hosted')
    expect(proposal.checked).toEqual([GUIDE.title, HINTS.title])
    expect(proposal.searchCost).toEqual({ searches: 1, usd: 0.01 })
  })
})

describe('Citations from hosted search', () => {
  it('are verified by Moko, so a page the provider cited but Moko cannot reach is dropped', async () => {
    const { app, project } = await accountApp('anthropic', {
      type: 'api_key',
      key: 'sk-ant-api03-search-route-test',
    })
    stubProvider(ANTHROPIC, {
      ...WEB,
      [HINTS.url]: () => new Response('gone', { status: 404 }),
    })

    await send(app, `/projects/${project.id}/direction/draft`, {})

    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal.grounding).toBe('hosted')
    expect(proposal.checked).toEqual([GUIDE.title])
    expect(JSON.stringify(proposal.graph)).not.toContain(HINTS.url)
  })
})

describe('Hosted search on an OpenAI API key', () => {
  it('adds the Responses web_search tool within the search cap and shows its cost', async () => {
    const { app, project } = await accountApp(
      'openai',
      { type: 'api_key', key: 'sk-openai-search-route-test' },
      'gpt-4.1',
    )
    const calls = stubProvider(OPENAI)

    expect((await send(app, `/projects/${project.id}/direction/draft`, {})).status).toBe(200)

    const [research, draft] = calls
    expect(toolsOf(research!)).toContainEqual({ type: 'web_search' })
    expect(research!.body.max_tool_calls).toBe(5)
    expect(JSON.stringify(toolsOf(draft!))).not.toContain('web_search')
    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal.grounding).toBe('hosted')
    expect(proposal.checked).toEqual([GUIDE.title, HINTS.title])
    expect(proposal.searchCost).toEqual({ searches: 1, usd: 0.01 })
  })
})

describe('Hosted search on the Codex sign-in', () => {
  it('adds live web_search and shows no cost, because the ChatGPT plan pays', async () => {
    const { app, project } = await accountApp('openai-codex', {
      type: 'oauth',
      refresh: 'codex-refresh',
      access: codexAccessToken(),
      expires: Date.now() + 3_600_000,
      accountId: 'chatgpt-acc-1',
      email: 'ada@example.com',
    })
    const calls = stubProvider(CODEX)

    expect((await send(app, `/projects/${project.id}/direction/draft`, {})).status).toBe(200)

    const [research, draft] = calls
    expect(toolsOf(research!)).toContainEqual({ type: 'web_search', external_web_access: true })
    expect(JSON.stringify(toolsOf(draft!))).not.toContain('web_search')
    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal.grounding).toBe('hosted')
    expect(proposal.checked).toEqual([GUIDE.title, HINTS.title])
    expect(proposal).not.toHaveProperty('searchCost')
  })
})

describe('Hosted search on a Gemini API key', () => {
  it('grounds Gemini 3 with Google Search beside the function tools', async () => {
    const { app, project } = await accountApp(
      'google',
      { type: 'api_key', key: 'gemini-search-route-test' },
      'gemini-3.5-flash',
    )
    const calls = stubProvider(GEMINI)

    expect((await send(app, `/projects/${project.id}/direction/draft`, {})).status).toBe(200)

    const [research, draft] = calls
    expect(toolsOf(research!)).toContainEqual({ googleSearch: {} })
    expect(research!.body.toolConfig).toMatchObject({ includeServerSideToolInvocations: true })
    expect(JSON.stringify(toolsOf(draft!))).not.toContain('googleSearch')
    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal.grounding).toBe('hosted')
    expect(proposal.checked).toEqual([GUIDE.title, HINTS.title])
    expect(proposal.searchCost).toEqual({ searches: 1, usd: 0.014 })
  })

  it('falls back to the free floor before Gemini 3, which cannot mix search with function tools', async () => {
    const { app, project } = await accountApp(
      'google',
      { type: 'api_key', key: 'gemini-search-route-test' },
      'gemini-2.5-flash',
    )
    const calls = stubProvider(GEMINI)

    expect((await send(app, `/projects/${project.id}/direction/draft`, {})).status).toBe(200)

    expect(JSON.stringify(toolsOf(calls[0]!))).not.toContain('googleSearch')
    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal.grounding).toBe('registry')
    expect(proposal).not.toHaveProperty('searchCost')
  })
})

const KIMI_SEARCH_URL = 'https://api.kimi.com/coding/v1/search'

describe("Kimi Code's search endpoint", () => {
  it('is called as a Moko web_search tool, with no cost shown on the plan', async () => {
    const { app, project } = await sparkProject()
    const seen = scriptModel({
      research: [
        toolReply('web_search', { query: 'spark join hints' }),
        toolReply('submit_brief', { ...SPARK_BRIEF, sources: [GUIDE, HINTS] }),
      ],
      draft_graph: SPARK_DRAFT,
      web: { [HINTS.url]: () => htmlPage('Hints') },
    })
    const searches: { body: Record<string, unknown>; authorization: string | null }[] = []
    const inner = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== KIMI_SEARCH_URL) return inner(input, init)
      searches.push({
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        authorization: new Headers(init?.headers).get('authorization'),
      })
      return Response.json({
        search_results: [
          {
            site_name: 'spark.apache.org',
            title: HINTS.title,
            url: HINTS.url,
            snippet: 'Join strategy hints',
          },
        ],
      })
    })

    expect((await send(app, `/projects/${project.id}/direction/draft`, {})).status).toBe(200)

    expect(searches).toEqual([
      {
        body: expect.objectContaining({ text_query: 'spark join hints' }),
        authorization: `Bearer ${KIMI_CONSOLE_KEY}`,
      },
    ])
    expect(JSON.stringify(seen.submit_brief![0]!.tools)).toContain('"web_search"')
    expect(JSON.stringify(seen.submit_brief![1])).toContain(HINTS.url)
    const proposal = (await readProject(app, project.id)).pathProposal
    expect(proposal.grounding).toBe('hosted')
    expect(proposal.checked).toEqual([GUIDE.title, HINTS.title])
    expect(proposal).not.toHaveProperty('searchCost')
  })
})
