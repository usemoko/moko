import { randomUUID } from 'node:crypto'

import type { TeachingPolicyView } from '@moko/agent-contract/teaching-policy'
import type { LearningStore } from '@moko/learning'
import { expect, vi } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { assistantReply, jsonError, mockAnthropicApi, sseResponse } from '../chat/helpers'
import type { AnthropicCalls, MessagesRequest } from '../chat/helpers'
import { createProjectChat } from '../grounded-turns-harness'
import { postJson } from '../helpers'
import { readSse } from '../sse'
import { oneTool, postTurn } from './helpers'
import { getPolicy } from './policy'

const GENERATION_TOOL = 'propose_teaching_policy'

const ATTRIBUTION = { provider: 'anthropic', account: 'origin@example.com', model: 'm-origin' }

type Reply = () => Response | Promise<Response>

interface GenerationProvider {
  api: AnthropicCalls
  turn: (reply: Reply) => void
  generate: (reply: (request: MessagesRequest) => Response | Promise<Response>) => void
  generationRequests: () => MessagesRequest[]
}

function toolNames(request: MessagesRequest): string[] {
  const tools = request.body.tools
  if (!Array.isArray(tools)) return []
  return tools.map((tool) => String((tool as { name?: unknown }).name))
}

function isGeneration(request: MessagesRequest): boolean {
  return toolNames(request).includes(GENERATION_TOOL)
}

function generationProvider(): GenerationProvider {
  const turns: Reply[] = []
  let generation: (request: MessagesRequest) => Response | Promise<Response> = () =>
    jsonError(500, 'api_error', 'no generation reply scripted')
  const api = mockAnthropicApi({
    messages: (request) => {
      if (isGeneration(request)) return generation(request)
      const next = turns.shift()
      if (next === undefined) throw new Error('unexpected teaching turn call')
      return next()
    },
  })
  return {
    api,
    turn: (reply) => turns.push(reply),
    generate: (reply) => {
      generation = reply
    },
    generationRequests: () => api.messages.filter(isGeneration),
  }
}

interface ProposedValue {
  dial: string
  level: string
  citedIds: string[]
  reason?: string
  tag?: string
}

function proposal(values: ProposedValue[], analysis = 'The learner has related prior work.') {
  return sseResponse(
    oneTool(GENERATION_TOOL, {
      analysis,
      values: values.map((value) => ({ reason: 'Cited attempts show this.', ...value })),
    }),
  )
}

function generationText(request: MessagesRequest): string {
  return JSON.stringify(request.body.messages ?? [])
}

function scopeByTitle(titles: Record<string, string>) {
  return (request: MessagesRequest): string | null => {
    if (!isGeneration(request)) return null
    const text = generationText(request)
    const match = Object.entries(titles).find(([title]) => text.includes(title))
    return match === undefined ? 'unknown' : match[1]
  }
}

interface SeedAttempt {
  statement: string
  help?: 'independent' | 'assisted'
  outcome?: 'solved' | 'partial' | 'not_yet'
  tags?: string[]
}

function seedAttempt(learning: LearningStore, chatId: string, seed: SeedAttempt): string {
  const problemId = randomUUID()
  expect(
    learning.commitTurn(chatId, 'Give me a problem.', { ...ATTRIBUTION, text: 'Problem.' }, [
      {
        kind: 'problem',
        id: problemId,
        statement: seed.statement,
        solution: 'origin prepared solution',
        ...(seed.tags !== undefined ? { tags: seed.tags } : {}),
      },
    ]),
  ).toBe(true)
  if (seed.help === 'assisted') {
    const hintId = randomUUID()
    expect(
      learning.commitTurn(chatId, 'Hint please.', { ...ATTRIBUTION, text: 'Hint.' }, [
        { kind: 'hint-offered', problemId, id: hintId, text: 'Look at the terms.' },
      ]),
    ).toBe(true)
    learning.practiceAction(chatId, problemId, { action: 'accept-hint', hintId })
  }
  const submitted = learning.practiceAction(chatId, problemId, {
    action: 'submit',
    response: `My answer to ${seed.statement}`,
  })
  const attemptId = submitted!.attempt!.id
  expect(
    learning.commitTurn(chatId, 'Review it.', { ...ATTRIBUTION, text: 'Feedback.' }, [
      {
        kind: 'feedback',
        attemptId,
        text: 'Feedback on the attempt.',
        ...(seed.outcome !== undefined ? { outcome: seed.outcome } : {}),
      },
    ]),
  ).toBe(true)
  return attemptId
}

interface ReuseScope {
  projectId: string
  chatId: string
  originChatId: string
  attemptIds: string[]
  scopePath: string
}

async function reuseScope(
  app: AgentApp,
  learning: LearningStore,
  seeds: SeedAttempt[],
  project: { title: string; goal: string } = {
    title: 'Raft again',
    goal: 'Raft log replication',
  },
): Promise<ReuseScope> {
  const origin = await createProjectChat(app, { title: 'Earlier Raft', goal: 'Consensus basics' })
  const attemptIds = seeds.map((seed) => seedAttempt(learning, origin.chatId, seed))
  const current = await createProjectChat(app, project)
  return {
    ...current,
    originChatId: origin.chatId,
    attemptIds,
    scopePath: `/projects/${current.projectId}`,
  }
}

async function grantReuse(
  app: AgentApp,
  scope: { projectId: string; chatId: string },
  text = 'Teach me Raft log replication',
): Promise<void> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chatId: scope.chatId, text }),
  })
  expect(response.status).toBe(200)
  let gate: { provider: string; account: string } | undefined
  for await (const event of readSse(response.body!)) {
    if (event.event === 'confirmation-required') {
      gate = JSON.parse(event.data) as { provider: string; account: string }
    }
  }
  expect(gate, 'a Reused-attempt confirmation gate').toBeDefined()
  const confirmed = await postJson(app, `/projects/${scope.projectId}/grounding-confirmations`, {
    provider: gate!.provider,
    account: gate!.account,
    dataKind: 'reused-attempts',
  })
  expect(confirmed.status).toBe(204)
}

async function settledPolicy(
  app: AgentApp,
  scopePath: string,
  done: (view: TeachingPolicyView) => boolean,
): Promise<TeachingPolicyView> {
  let latest: TeachingPolicyView | undefined
  await vi.waitFor(async () => {
    latest = (await getPolicy(app, scopePath)).body
    expect(done(latest)).toBe(true)
  })
  return latest!
}

function dialOf(view: TeachingPolicyView, dial: string) {
  return view.dials.find((entry) => entry.dial === dial)!
}

async function editGoal(
  app: AgentApp,
  projectId: string,
  goal: string,
  title = 'Raft again',
): Promise<void> {
  const response = await app.request(`http://127.0.0.1/projects/${projectId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title,
      goal,
      path: ['Read sources', 'Practice'],
      nextStep: 'Ground a turn',
    }),
  })
  expect(response.status).toBe(200)
}

async function textTurn(
  app: AgentApp,
  provider: GenerationProvider,
  chatId: string,
  text = 'Teach me Raft log replication',
): Promise<string[]> {
  provider.turn(() => sseResponse(assistantReply('Here is the idea.')))
  return postTurn(app, { chatId, text })
}

function backgroundTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50))
}

export {
  backgroundTick,
  dialOf,
  editGoal,
  textTurn,
  GENERATION_TOOL,
  generationProvider,
  generationText,
  grantReuse,
  isGeneration,
  proposal,
  reuseScope,
  scopeByTitle,
  seedAttempt,
  settledPolicy,
}
export type { GenerationProvider, ProposedValue, ReuseScope, SeedAttempt }
