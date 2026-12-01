import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer, GUI_WEBVIEW_ORIGINS } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import {
  assistantReply,
  CHAT_CREDENTIAL,
  createChat,
  mockAnthropicApi,
  sseResponse,
  type MessagesRequest,
} from './chat/helpers'
import { createTempCredentialStore, postJson } from './helpers'
import type { TempCredentialStore } from './helpers'

/**
 * HTTP seam tests for Projects (#92): draft through the provider (no create
 * until confirm), plan edit + goal history, Project chat membership, delete
 * cascade, and Standalone chat independence. Fetch is stubbed; never hits
 * real providers or store tables directly.
 */

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})
async function appWithAccount(
  credential: typeof CHAT_CREDENTIAL = CHAT_CREDENTIAL,
): Promise<{ app: AgentApp; store: AuthCredentialStore }> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', credential)
  return { app: createAgentServer({ session: createSession({ credentialStore: store }) }), store }
}

function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

function toolUseReply(name: string, input: Record<string, unknown>): string {
  const inputJson = JSON.stringify(input)
  return [
    frame('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_draft',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-5-5',
        content: [],
        usage: { input_tokens: 8, output_tokens: 0 },
      },
    }),
    frame('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 'toolu_draft_1', name, input: {} },
    }),
    frame('content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: inputJson },
    }),
    frame('content_block_stop', { type: 'content_block_stop', index: 0 }),
    frame('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'tool_use' },
      usage: { output_tokens: 12 },
    }),
    frame('message_stop', { type: 'message_stop' }),
  ].join('')
}

function toolNames(request: MessagesRequest): string[] {
  const tools = request.body.tools
  if (!Array.isArray(tools)) return []
  const names: string[] = []
  for (const tool of tools) {
    if (!tool || typeof tool !== 'object' || !('name' in tool) || typeof tool.name !== 'string') {
      continue
    }
    // Pi's Anthropic adapter can declare an inactive cache placeholder.
    if (
      tool.name === '__pi_deferred_placeholder__' &&
      'defer_loading' in tool &&
      tool.defer_loading === true
    ) {
      continue
    }
    names.push(tool.name)
  }
  return names
}

const SAMPLE_DRAFT = {
  title: 'Stale reads',
  goal: 'Diagnose stale reads in a replica set',
  path: ['Replication lag basics', 'Read-your-writes', 'Quorum trade-offs'],
  nextStep: 'Sketch where a stale read can appear',
} as const

const MISSING_PROJECT_ID = '00000000-0000-4000-8000-000000000099'

describe('POST /projects/draft', () => {
  it('drafts through the provider with only draft_project and creates nothing', async () => {
    const api = mockAnthropicApi({
      messages: () => sseResponse(toolUseReply('draft_project', { ...SAMPLE_DRAFT })),
    })
    const { app } = await appWithAccount()

    const draft = await postJson(app, '/projects/draft', {
      goal: 'Diagnose stale reads in a replica set',
    })
    expect(draft.status).toBe(200)
    expect(await draft.json()).toEqual(SAMPLE_DRAFT)

    expect(api.messages.length).toBeGreaterThanOrEqual(1)
    const first = api.messages[0]!
    expect(toolNames(first)).toEqual(['draft_project'])
    // No chat history, no desktop tools.
    expect(toolNames(first).some((n) => /bash|shell|fs|browser|read_file/i.test(n))).toBe(false)

    const listed = await app.request('http://127.0.0.1/projects')
    expect(listed.status).toBe(200)
    expect(await listed.json()).toEqual({ projects: [] })
  })

  it('surfaces incomplete provider drafts as recoverable errors without creating', async () => {
    mockAnthropicApi({
      messages: () =>
        sseResponse(
          toolUseReply('draft_project', {
            title: 'Half baked',
            goal: 'Something',
            path: [],
            nextStep: null,
          }),
        ),
    })
    const { app } = await appWithAccount()

    const draft = await postJson(app, '/projects/draft', { goal: 'Something' })
    expect(draft.status).toBe(502)
    const body = (await draft.json()) as { error: string }
    expect(body.error.length).toBeGreaterThan(0)

    expect(await (await app.request('http://127.0.0.1/projects')).json()).toEqual({
      projects: [],
    })
  })
})

describe('Project create, edit, chats, delete', () => {
  it('confirms a reviewed plan, records goal history on edit, and nests chats', async () => {
    const { app } = await appWithAccount()

    const created = await postJson(app, '/projects', {
      title: 'Stale reads',
      goal: 'Diagnose stale reads',
      path: ['Lag', 'Quorum'],
      nextStep: 'Try a scenario',
    })
    expect(created.status).toBe(201)
    const project = (await created.json()) as {
      id: string
      title: string
      goal: string
      path: string[]
      nextStep: string | null
      goalHistory: { goal: string; changedAt: number }[]
    }
    expect(project.title).toBe('Stale reads')
    expect(project.goalHistory).toEqual([expect.objectContaining({ goal: 'Diagnose stale reads' })])

    const chatRes = await app.request(`http://127.0.0.1/projects/${project.id}/chats`, {
      method: 'POST',
    })
    expect(chatRes.status).toBe(201)
    const projectChat = (await chatRes.json()) as {
      id: string
      projectId?: string
      title: string
    }
    expect(projectChat.projectId).toBe(project.id)

    const detail = await app.request(`http://127.0.0.1/chats/${projectChat.id}`)
    expect(detail.status).toBe(200)
    const detailBody = (await detail.json()) as { chat: { projectId?: string } }
    expect(detailBody.chat.projectId).toBe(project.id)

    mockAnthropicApi({ messages: () => sseResponse(assistantReply('Replication takes time.')) })
    const turn = await postJson(app, '/chat', {
      chatId: projectChat.id,
      text: 'Why might a replica be behind?',
    })
    expect(await turn.text()).toContain('event: done')

    // Learner may skip path / next step on save.
    const patched = await app.request(`http://127.0.0.1/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Stale reads',
        goal: 'Explain causal consistency briefly',
        path: [],
        nextStep: null,
      }),
    })
    expect(patched.status).toBe(200)
    const updated = (await patched.json()) as typeof project
    expect(updated.goal).toBe('Explain causal consistency briefly')
    expect(updated.path).toEqual([])
    expect(updated.nextStep).toBeNull()
    expect(updated.goalHistory.map((h) => h.goal)).toEqual([
      'Diagnose stale reads',
      'Explain causal consistency briefly',
    ])

    const savedChat = await app.request(`http://127.0.0.1/chats/${projectChat.id}`)
    expect(savedChat.status).toBe(200)
    expect(await savedChat.json()).toMatchObject({
      messages: [
        { role: 'user', text: 'Why might a replica be behind?' },
        { role: 'assistant', text: 'Replication takes time.' },
      ],
    })

    // Standalone create remains without projectId.
    const standalone = await createChat(app)
    expect(standalone).not.toHaveProperty('projectId')
    const standaloneDetail = await app.request(`http://127.0.0.1/chats/${standalone.id}`)
    const standaloneBody = (await standaloneDetail.json()) as { chat: { projectId?: string } }
    expect(standaloneBody.chat).not.toHaveProperty('projectId')

    const deleted = await app.request(`http://127.0.0.1/projects/${project.id}`, {
      method: 'DELETE',
    })
    expect(deleted.status).toBe(204)

    expect(
      (
        await app.request(`http://127.0.0.1/projects/${project.id}/chats`, {
          method: 'POST',
        })
      ).status,
    ).toBe(404)
    expect((await app.request(`http://127.0.0.1/chats/${projectChat.id}`)).status).toBe(404)

    // Standalone chat survives Project deletion.
    expect((await app.request(`http://127.0.0.1/chats/${standalone.id}`)).status).toBe(200)

    const missing = await app.request(`http://127.0.0.1/projects/${MISSING_PROJECT_ID}`, {
      method: 'DELETE',
    })
    expect(missing.status).toBe(404)
  })

  it('allows PATCH preflight from gui origins', async () => {
    const { app } = await appWithAccount()
    const origin = GUI_WEBVIEW_ORIGINS[0]!
    const response = await app.request('http://127.0.0.1/projects/x', {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'content-type',
      },
    })
    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe(origin)
    const allow = response.headers.get('access-control-allow-methods') ?? ''
    expect(allow.toUpperCase()).toContain('PATCH')
  })
})

describe('draft without account', () => {
  it('rejects draft when no provider account is stored', async () => {
    temp = await createTempCredentialStore()
    const store = createCredentialStore(temp.path)
    stores.push(store)
    const app = createAgentServer({ session: createSession({ credentialStore: store }) })

    mockAnthropicApi({ messages: () => sseResponse(assistantReply('nope')) })
    const draft = await postJson(app, '/projects/draft', { goal: 'Anything' })
    expect(draft.status).toBe(401)
  })
})
