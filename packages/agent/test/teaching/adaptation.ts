import { expect } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { assistantReply, mockAnthropicApi, sseResponse } from '../chat/helpers'
import type { AnthropicCalls } from '../chat/helpers'
import { postJson } from '../helpers'
import { readSse } from '../sse'
import { isGeneration } from './generation'
import { oneTool, practiceProblemId } from './helpers'

interface ScriptedProvider {
  api: AnthropicCalls
  reply: (next: () => string) => void
}

function scriptedProvider(): ScriptedProvider {
  const queue: (() => string)[] = []
  const api = mockAnthropicApi({
    messages: (request) => {
      if (isGeneration(request)) return sseResponse(assistantReply('No policy.'))
      const next = queue.shift()
      if (next === undefined) throw new Error('unexpected provider call')
      return sseResponse(next())
    },
  })
  return { api, reply: (next) => queue.push(next) }
}

interface Frame {
  event: string
  data: Record<string, unknown>
}

interface AdaptationFrame {
  id: string
  tag: string
  dial: 'guidance' | 'hint_start'
  from: string
  to: string
  reason: 'sticking-point' | 'demonstrated' | 'correction'
  attemptIds: string[]
  undone: boolean
}

interface ReplayLog {
  turns: number
  adaptations: AdaptationFrame[]
}

async function turnFrames(app: AgentApp, body: Record<string, unknown>): Promise<Frame[]> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  expect(response.status).toBe(200)
  const frames: Frame[] = []
  for await (const event of readSse(response.body!)) {
    frames.push({ event: event.event, data: JSON.parse(event.data) as Record<string, unknown> })
  }
  expect(frames.map(({ event }) => event)).toContain('done')
  expect(frames.find(({ event }) => event === 'error')).toBeUndefined()
  return frames
}

type Help = 'independent' | 'assisted'

interface AttemptScript {
  tags: string[]
  outcome?: 'solved' | 'partial' | 'not_yet'
  help?: Help
  hints?: number
  statement?: string
}

class Replay {
  readonly log: ReplayLog = { turns: 0, adaptations: [] }

  constructor(
    readonly app: AgentApp,
    readonly provider: ScriptedProvider,
    readonly chatId: string,
  ) {}

  async turn(body: Record<string, unknown>, reply: () => string): Promise<AdaptationFrame[]> {
    this.provider.reply(reply)
    const frames = await turnFrames(this.app, { chatId: this.chatId, ...body })
    this.log.turns += 1
    const notes = frames
      .filter(({ event }) => event === 'adaptation')
      .map(({ data }) => data as unknown as AdaptationFrame)
    this.log.adaptations.push(...notes)
    return notes
  }

  say(text: string, reply: () => string = () => assistantReply('Sure.')) {
    return this.turn({ text }, reply)
  }

  async attempt(script: AttemptScript): Promise<string> {
    await this.turn({ action: 'practice' }, () =>
      oneTool('propose_practice_problem', {
        statement: script.statement ?? `Problem ${this.log.turns}`,
        solution: 'a prepared solution',
        tags: script.tags,
      }),
    )
    const problemId = await practiceProblemId(this.app, this.chatId)
    const hints = script.hints ?? (script.help === 'assisted' ? 1 : 0)
    for (let index = 0; index < hints; index += 1) {
      await this.turn({ text: 'Can I get a hint?' }, () =>
        oneTool('offer_hint', { text: 'Think about the majority.' }),
      )
      const practice = await this.app.request(`http://127.0.0.1/chats/${this.chatId}/practice`)
      const { problem } = (await practice.json()) as { problem: { hintOffer?: { id: string } } }
      if (script.help === 'assisted' && problem.hintOffer !== undefined) {
        const accepted = await postJson(this.app, `/chats/${this.chatId}/practice/${problemId}`, {
          action: 'accept-hint',
          hintId: problem.hintOffer.id,
        })
        expect(accepted.status).toBe(200)
      } else if (problem.hintOffer !== undefined) {
        await postJson(this.app, `/chats/${this.chatId}/practice/${problemId}`, {
          action: 'decline-hint',
          hintId: problem.hintOffer.id,
        })
      }
    }
    const submitted = await postJson(this.app, `/chats/${this.chatId}/practice/${problemId}`, {
      action: 'submit',
      response: 'My attempt at it.',
    })
    expect(submitted.status).toBe(200)
    const { attempt } = (await submitted.json()) as {
      attempt: { id: string; classification: Help }
    }
    expect(attempt.classification).toBe(script.help ?? 'independent')
    await this.turn({ action: 'feedback', problemId }, () =>
      oneTool('give_attempt_feedback', {
        attemptId: attempt.id,
        text: 'Feedback on the attempt.',
        ...(script.outcome !== undefined ? { outcome: script.outcome } : {}),
      }),
    )
    return attempt.id
  }

  correct(attemptId: string, outcome: 'solved' | 'partial' | 'not_yet') {
    return this.say('I think that feedback was wrong.', () =>
      oneTool('correct_feedback', { attemptId, text: 'You were right after all.', outcome }),
    )
  }
}

async function undoAdaptation(app: AgentApp, chatId: string, noteId: string) {
  const response = await postJson(app, `/chats/${chatId}/adaptations/${noteId}/undo`, {})
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

export { Replay, scriptedProvider, turnFrames, undoAdaptation }
export type { AdaptationFrame, ScriptedProvider }
