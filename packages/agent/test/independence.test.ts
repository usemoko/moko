import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { assistantReply, createChat, mockAnthropicApi, sseResponse } from './chat/helpers'
import { createProjectChat } from './grounded-turns-harness'
import { postJson } from './helpers'
import { readSse } from './sse'
import { oneTool, practiceProblemId, teachingHarness } from './teaching/helpers'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function harness() {
  const h = await teachingHarness()
  cleanups.push(h.cleanup)
  return h
}

function scriptedProvider(): (next: string) => void {
  const queue: string[] = []
  mockAnthropicApi({
    messages: (request) => {
      if (JSON.stringify(request.body.tools ?? []).includes('propose_teaching_policy')) {
        return sseResponse(assistantReply('No policy.'))
      }
      const next = queue.shift()
      if (next === undefined) throw new Error('unexpected provider call')
      return sseResponse(next)
    },
  })
  return (next) => queue.push(next)
}

async function turn(app: AgentApp, body: Record<string, unknown>) {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  expect(response.status).toBe(200)
  const events: { event: string; data: Record<string, unknown> }[] = []
  for await (const event of readSse(response.body!)) {
    events.push({ event: event.event, data: JSON.parse(event.data) as Record<string, unknown> })
  }
  expect(events.map((e) => e.event)).toContain('done')
  return events
}

async function openProblem(
  app: AgentApp,
  reply: (next: string) => void,
  chatId: string,
  tags: string[],
): Promise<string> {
  reply(
    oneTool('propose_practice_problem', {
      statement: `Problem ${Math.random()}`,
      solution: 'a prepared solution',
      tags,
    }),
  )
  await turn(app, { chatId, action: 'practice' })
  return practiceProblemId(app, chatId)
}

async function act(app: AgentApp, chatId: string, problemId: string, body: object) {
  const response = await postJson(app, `/chats/${chatId}/practice/${problemId}`, body)
  expect(response.status).toBe(200)
}

async function readIndependence(app: AgentApp, projectId: string) {
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/independence`)
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

describe('Independence view (#158)', () => {
  it('counts Independent, Assisted and revealed work per Concept tag in a Project', async () => {
    const reply = scriptedProvider()
    const { app } = await harness()
    const { projectId, chatId } = await createProjectChat(app)

    const solo = await openProblem(app, reply, chatId, ['quorum'])
    await act(app, chatId, solo, { action: 'submit', response: 'My own answer.' })

    const helped = await openProblem(app, reply, chatId, ['quorum', 'leader-election'])
    reply(oneTool('offer_hint', { text: 'Count the voters.' }))
    const offered = await turn(app, { chatId, text: 'Get help: a hint please' })
    const hintId = String(offered.find((e) => e.event === 'hint-offered')!.data.id)
    await act(app, chatId, helped, { action: 'accept-hint', hintId })
    await act(app, chatId, helped, { action: 'submit', response: 'With the hint.' })

    const shown = await openProblem(app, reply, chatId, ['leader-election'])
    await act(app, chatId, shown, { action: 'reveal' })

    const { status, body } = await readIndependence(app, projectId)
    expect(status).toBe(200)
    expect(body).toEqual({
      independence: {
        total: { independent: 1, assisted: 1, revealed: 1 },
        byTag: [
          { tag: 'quorum', counts: { independent: 1, assisted: 1, revealed: 0 } },
          { tag: 'leader-election', counts: { independent: 0, assisted: 1, revealed: 1 } },
        ],
        untagged: { independent: 0, assisted: 0, revealed: 0 },
      },
    })
  })

  it('ignores work outside the Project and 404s an unknown Project', async () => {
    const reply = scriptedProvider()
    const { app } = await harness()
    const { projectId } = await createProjectChat(app)
    const loose = await createChat(app)
    const problemId = await openProblem(app, reply, loose.id, [])
    await act(app, loose.id, problemId, { action: 'submit', response: 'Outside.' })

    const { body } = await readIndependence(app, projectId)
    expect(body).toEqual({
      independence: {
        total: { independent: 0, assisted: 0, revealed: 0 },
        byTag: [],
        untagged: { independent: 0, assisted: 0, revealed: 0 },
      },
    })
    const missing = await readIndependence(app, '00000000-0000-4000-8000-000000000000')
    expect(missing.status).toBe(404)
  })
})
