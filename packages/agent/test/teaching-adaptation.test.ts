import { stabilitySignals } from '@moko/learning/adaptation'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { createChat } from './chat/helpers'
import { createProjectChat } from './grounded-turns-harness'
import { postJson } from './helpers'
import { readSse } from './sse'
import { Replay, scriptedProvider, undoAdaptation } from './teaching/adaptation'
import { chatMessages, oneTool, teachingHarness } from './teaching/helpers'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function replay(): Promise<Replay> {
  const provider = scriptedProvider()
  const harness = await teachingHarness()
  cleanups.push(harness.cleanup)
  const chat = await createChat(harness.app)
  return new Replay(harness.app, provider, chat.id)
}

interface DialView {
  dial: string
  level: string
  tags: { tag: string; level: string; source: string; locked: boolean }[]
}

interface PolicyView {
  dials: DialView[]
  changes: {
    trigger: string
    dial: string
    tag: string | null
    to: string | null
    citedIds: string[]
  }[]
}

async function policy(app: AgentApp, chatId: string): Promise<PolicyView> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/policy`)
  expect(response.status).toBe(200)
  return (await response.json()) as PolicyView
}

async function tagDials(r: Replay, tag: string) {
  const view = await policy(r.app, r.chatId)
  const at = (dial: string) => {
    const entry = view.dials.find((candidate) => candidate.dial === dial)!
    return (
      entry.tags.find((value) => value.tag === tag) ?? {
        level: entry.level,
        source: 'scope',
        locked: false,
      }
    )
  }
  return { guidance: at('guidance'), hint_start: at('hint_start') }
}

async function levels(r: Replay, tag: string) {
  const dials = await tagDials(r, tag)
  return { guidance: dials.guidance.level, hint_start: dials.hint_start.level }
}

const DEFAULTS = { guidance: 'independent_problem', hint_start: 'method' }

async function lockTag(r: Replay, dial: string, level: string, tag: string) {
  const response = await r.app.request(`http://127.0.0.1/chats/${r.chatId}/policy/overrides`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ dial, level, tag }),
  })
  expect(response.status).toBe(200)
}

describe('Tier A: sticking point', () => {
  it('starts hints on a tag with a worked step after 2 of 3 Assisted attempts struggle, and says so next turn', async () => {
    const r = await replay()
    await r.attempt({ tags: ['leader-election'], outcome: 'solved' })
    const first = await r.attempt({
      tags: ['log-replication'],
      outcome: 'partial',
      help: 'assisted',
    })
    await r.attempt({ tags: ['log-replication'], outcome: 'solved', help: 'assisted' })
    expect(r.log.adaptations).toEqual([])
    const third = await r.attempt({
      tags: ['log-replication'],
      outcome: 'not_yet',
      help: 'assisted',
    })
    expect(r.log.adaptations).toEqual([])

    const notes = await r.say('What should I look at next?')
    expect(notes).toEqual([
      {
        id: expect.any(String),
        tag: 'log-replication',
        dial: 'hint_start',
        from: 'method',
        to: 'worked_step',
        reason: 'sticking-point',
        attemptIds: [first, third],
        undone: false,
      },
    ])
    expect(await levels(r, 'log-replication')).toEqual({ ...DEFAULTS, hint_start: 'worked_step' })
    expect(await levels(r, 'leader-election')).toEqual(DEFAULTS)

    expect(await r.say('And then?')).toEqual([])
    const messages = await chatMessages(r.app, r.chatId)
    expect(messages.at(-3)).toMatchObject({ adaptations: notes })
    expect(messages.at(-1)).not.toHaveProperty('adaptations')
  })

  it('scaffolds problems instead when the struggling attempts were Independent or mixed', async () => {
    const r = await replay()
    const a = await r.attempt({ tags: ['quorum'], outcome: 'not_yet' })
    const b = await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted' })
    const [note] = await r.say('Next?')
    expect(note).toMatchObject({
      dial: 'guidance',
      from: 'independent_problem',
      to: 'guided_problem',
      reason: 'sticking-point',
      attemptIds: [a, b],
    })
    expect(await levels(r, 'quorum')).toEqual({ ...DEFAULTS, guidance: 'guided_problem' })
  })

  it('treats a problem with two tags as evidence for each tag', async () => {
    const r = await replay()
    await r.attempt({ tags: ['terms', 'votes'], outcome: 'partial' })
    await r.attempt({ tags: ['terms', 'votes'], outcome: 'partial' })
    const notes = await r.say('Next?')
    expect(notes.map(({ tag, dial, to }) => [tag, dial, to])).toEqual([
      ['terms', 'guidance', 'guided_problem'],
      ['votes', 'guidance', 'guided_problem'],
    ])
  })
})

describe('Tier A: Demonstrated and overflow', () => {
  it('overflows to hint start when guidance is already at independent problems', async () => {
    const r = await replay()
    await r.attempt({ tags: ['leader-election'], outcome: 'solved' })
    const second = await r.attempt({ tags: ['leader-election'], outcome: 'solved' })
    const first = r.log.adaptations
    expect(first).toEqual([])
    const [note] = await r.say('Next?')
    expect(note).toMatchObject({
      tag: 'leader-election',
      dial: 'hint_start',
      from: 'method',
      to: 'nudge',
      reason: 'demonstrated',
    })
    expect(note!.attemptIds).toHaveLength(2)
    expect(note!.attemptIds[1]).toBe(second)
    expect(await levels(r, 'leader-election')).toEqual({ ...DEFAULTS, hint_start: 'nudge' })
  })

  it('steps guidance back first after earlier scaffolding', async () => {
    const r = await replay()
    await r.attempt({ tags: ['quorum'], outcome: 'partial' })
    await r.attempt({ tags: ['quorum'], outcome: 'partial' })
    await r.attempt({ tags: ['quorum'], outcome: 'solved' })
    await r.attempt({ tags: ['quorum'], outcome: 'solved' })
    await r.say('Next?')
    expect(r.log.adaptations.map(({ dial, from, to, reason }) => [dial, from, to, reason])).toEqual(
      [
        ['guidance', 'independent_problem', 'guided_problem', 'sticking-point'],
        ['guidance', 'guided_problem', 'independent_problem', 'demonstrated'],
      ],
    )
    expect(await levels(r, 'quorum')).toEqual(DEFAULTS)
  })

  it('needs both of the last 2 attempts to be Independent and solved', async () => {
    const r = await replay()
    await r.attempt({ tags: ['quorum'], outcome: 'solved' })
    await r.attempt({ tags: ['quorum'], outcome: 'solved', help: 'assisted' })
    await r.say('Next?')
    expect(r.log.adaptations).toEqual([])
    expect(await levels(r, 'quorum')).toEqual(DEFAULTS)
  })

  it('moves the other dial when the chosen one is locked by the learner', async () => {
    const r = await replay()
    await r.attempt({ tags: ['quorum'], outcome: 'solved' })
    await lockTag(r, 'hint_start', 'method', 'quorum')
    await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted' })
    await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted' })
    const [note] = await r.say('Next?')
    expect(note).toMatchObject({ dial: 'guidance', to: 'guided_problem' })
    expect(await levels(r, 'quorum')).toEqual({ ...DEFAULTS, guidance: 'guided_problem' })
  })

  it('changes nothing when neither dial can move', async () => {
    const r = await replay()
    await r.attempt({ tags: ['quorum'], outcome: 'solved' })
    await lockTag(r, 'guidance', 'independent_problem', 'quorum')
    await lockTag(r, 'hint_start', 'nudge', 'quorum')
    await r.attempt({ tags: ['quorum'], outcome: 'solved' })
    await r.say('Next?')
    expect(r.log.adaptations).toEqual([])
    expect(await levels(r, 'quorum')).toEqual({ ...DEFAULTS, hint_start: 'nudge' })
  })
})

describe('Tier A: fresh window', () => {
  it('only counts attempts made after the last move on the tag', async () => {
    const r = await replay()
    await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted' })
    await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted' })
    await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted' })
    await r.say('Next?')
    expect(r.log.adaptations.map(({ to }) => to)).toEqual(['worked_step'])

    await r.attempt({ tags: ['quorum'], outcome: 'not_yet', help: 'assisted' })
    await r.say('Next?')
    expect(r.log.adaptations.map(({ dial, to }) => [dial, to])).toEqual([
      ['hint_start', 'worked_step'],
      ['guidance', 'guided_problem'],
    ])
  })
})

async function editTag(r: Replay, action: 'rename' | 'merge', body: Record<string, string>) {
  const response = await postJson(r.app, `/chats/${r.chatId}/policy/tags/${action}`, body)
  expect(response.status).toBe(200)
}

describe('Tier A: tag rename and merge carry the adaptation ledger', () => {
  it('keeps the fresh window across a rename', async () => {
    const r = await replay()
    await r.attempt({ tags: ['log-replication'], outcome: 'partial', help: 'assisted' })
    await r.attempt({ tags: ['log-replication'], outcome: 'partial', help: 'assisted' })
    await r.say('Next?')
    expect(r.log.adaptations.map(({ dial, to }) => [dial, to])).toEqual([
      ['hint_start', 'worked_step'],
    ])

    await editTag(r, 'rename', { from: 'log-replication', to: 'replication' })
    expect(await levels(r, 'replication')).toEqual({ ...DEFAULTS, hint_start: 'worked_step' })
    await r.attempt({ tags: ['replication'], outcome: 'not_yet', help: 'assisted' })
    await r.say('Next?')
    expect(r.log.adaptations).toHaveLength(1)
    expect(await levels(r, 'replication')).toEqual({ ...DEFAULTS, hint_start: 'worked_step' })
  })

  it('still reverts a move through a Correction after a rename', async () => {
    const r = await replay()
    const first = await r.attempt({
      tags: ['log-replication'],
      outcome: 'partial',
      help: 'assisted',
    })
    await r.attempt({ tags: ['log-replication'], outcome: 'partial', help: 'assisted' })
    await r.say('Next?')

    await editTag(r, 'rename', { from: 'log-replication', to: 'replication' })
    await r.correct(first, 'solved')
    expect(await levels(r, 'replication')).toEqual(DEFAULTS)
    const [note] = await r.say('Thanks.')
    expect(note).toMatchObject({
      tag: 'replication',
      dial: 'hint_start',
      from: 'worked_step',
      to: 'method',
      reason: 'correction',
      attemptIds: [first],
    })
  })

  it('keeps the fresh window of the merged tag after a merge', async () => {
    const r = await replay()
    await r.attempt({ tags: ['votes'], outcome: 'partial', help: 'assisted' })
    await r.attempt({ tags: ['votes'], outcome: 'partial', help: 'assisted' })
    await r.say('Next?')
    expect(r.log.adaptations).toHaveLength(1)
    await r.attempt({ tags: ['terms'], outcome: 'solved' })

    await editTag(r, 'merge', { from: 'votes', into: 'terms' })
    await r.attempt({ tags: ['terms'], outcome: 'not_yet', help: 'assisted' })
    await r.say('Next?')
    expect(r.log.adaptations).toHaveLength(1)
    expect(await levels(r, 'terms')).toEqual(DEFAULTS)
  })
})

describe('Tier A: Corrections', () => {
  it('restores the earlier level with a correction note when the evidence no longer holds', async () => {
    const r = await replay()
    const first = await r.attempt({
      tags: ['log-replication'],
      outcome: 'partial',
      help: 'assisted',
    })
    await r.attempt({ tags: ['log-replication'], outcome: 'partial', help: 'assisted' })
    await r.say('Next?')
    expect(await levels(r, 'log-replication')).toEqual({ ...DEFAULTS, hint_start: 'worked_step' })

    expect(await r.correct(first, 'solved')).toEqual([])
    expect(await levels(r, 'log-replication')).toEqual(DEFAULTS)
    const [note] = await r.say('Thanks.')
    expect(note).toMatchObject({
      tag: 'log-replication',
      dial: 'hint_start',
      from: 'worked_step',
      to: 'method',
      reason: 'correction',
      attemptIds: [first],
    })

    const view = await policy(r.app, r.chatId)
    expect(view.changes.map(({ trigger }) => trigger)).toEqual(
      expect.arrayContaining(['adapted', 'correction']),
    )
  })

  it('keeps a move whose evidence still holds after the Correction', async () => {
    const r = await replay()
    const first = await r.attempt({ tags: ['quorum'], outcome: 'partial' })
    await r.attempt({ tags: ['quorum'], outcome: 'partial' })
    await r.say('Next?')
    await r.correct(first, 'not_yet')
    expect(await r.say('Ok.')).toEqual([])
    expect(await levels(r, 'quorum')).toEqual({ ...DEFAULTS, guidance: 'guided_problem' })
  })

  it('re-runs the rule so a Correction can create a sticking point', async () => {
    const r = await replay()
    const first = await r.attempt({ tags: ['quorum'], outcome: 'solved', help: 'assisted' })
    await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted' })
    await r.correct(first, 'partial')
    const [note] = await r.say('Ok.')
    expect(note).toMatchObject({ reason: 'sticking-point', dial: 'hint_start', to: 'worked_step' })
  })
})

describe('Tier A: undo as a Learner override', () => {
  it('restores the earlier level, locks it, and later moves go to the other dial', async () => {
    const r = await replay()
    await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted' })
    await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted' })
    const [note] = await r.say('Next?')

    const undone = await undoAdaptation(r.app, r.chatId, note!.id)
    expect(undone).toEqual({ status: 200, body: { ...note, undone: true } })
    const dials = await tagDials(r, 'quorum')
    expect(dials.hint_start).toMatchObject({ level: 'method', source: 'learner', locked: true })

    await r.attempt({ tags: ['quorum'], outcome: 'not_yet', help: 'assisted' })
    await r.attempt({ tags: ['quorum'], outcome: 'not_yet', help: 'assisted' })
    const [next] = await r.say('Next?')
    expect(next).toMatchObject({ dial: 'guidance', to: 'guided_problem' })
    expect(await levels(r, 'quorum')).toEqual({ guidance: 'guided_problem', hint_start: 'method' })

    const messages = await chatMessages(r.app, r.chatId)
    const announced = messages.flatMap(
      (message) => (message.adaptations as { id: string; undone: boolean }[] | undefined) ?? [],
    )
    expect(announced.find(({ id }) => id === note!.id)).toMatchObject({ undone: true })
  })

  it('rejects an unknown note', async () => {
    const r = await replay()
    const response = await undoAdaptation(r.app, r.chatId, '00000000-0000-4000-8000-000000000000')
    expect(response.status).toBe(404)
  })
})

describe('Tier A: what never moves a dial', () => {
  it('ignores checks, skips and hint counts', async () => {
    const r = await replay()
    await r.attempt({ tags: ['quorum'], outcome: 'solved', help: 'assisted', hints: 3 })
    await r.attempt({ tags: ['quorum'], outcome: 'partial', help: 'assisted', hints: 2 })
    await r.attempt({ tags: ['quorum'], outcome: 'solved', hints: 2 })
    for (let index = 0; index < 3; index += 1) {
      await r.say('Check me on quorums', () =>
        oneTool('ask_check_question', { question: 'How many of 5 form a quorum?', tag: 'quorum' }),
      )
      if (index === 0) await r.say('skip')
      else {
        await r.say('Two', () =>
          oneTool('record_check_outcome', { outcome: 'missed', text: 'It is 3 of 5.' }),
        )
      }
    }
    await r.say('Next?')
    expect(r.log.adaptations).toEqual([])
    expect(await levels(r, 'quorum')).toEqual(DEFAULTS)
  })

  it('ignores untagged attempts and Reused attempts from other Projects', async () => {
    const provider = scriptedProvider()
    const harness = await teachingHarness()
    cleanups.push(harness.cleanup)
    const origin = await createProjectChat(harness.app, {
      title: 'Earlier',
      goal: 'Raft stale reads',
    })
    const before = new Replay(harness.app, provider, origin.chatId)
    const statement = 'Explain stale reads in Raft followers'
    await before.attempt({ tags: ['stale-reads'], outcome: 'not_yet', statement })
    await before.attempt({ tags: [], outcome: 'not_yet', statement })
    await before.attempt({ tags: [], outcome: 'not_yet', statement })

    const current = await createProjectChat(harness.app, { title: 'Now', goal: 'Raft stale reads' })
    const gate = await harness.app.request('http://127.0.0.1/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chatId: current.chatId, text: 'Teach me about stale reads in Raft' }),
    })
    let destination: Record<string, string> | undefined
    for await (const event of readSse(gate.body!)) {
      if (event.event === 'confirmation-required') {
        destination = JSON.parse(event.data) as Record<string, string>
      }
    }
    const confirmed = await postJson(
      harness.app,
      `/projects/${current.projectId}/grounding-confirmations`,
      {
        provider: destination!.provider,
        account: destination!.account,
        dataKind: 'reused-attempts',
      },
    )
    expect(confirmed.status).toBe(204)
    const after = new Replay(harness.app, provider, current.chatId)
    await after.attempt({ tags: ['stale-reads'], outcome: 'not_yet' })
    await after.say('Next?')
    expect(before.log.adaptations).toEqual([])
    expect(after.log.adaptations).toEqual([])
    expect(await levels(after, 'stale-reads')).toEqual(DEFAULTS)
  })
})

describe('Tier A: provider budget', () => {
  it('makes no provider call beyond one per turn while adapting', async () => {
    const r = await replay()
    await r.attempt({ tags: ['quorum'], outcome: 'partial' })
    await r.attempt({ tags: ['quorum'], outcome: 'partial' })
    await r.say('Next?')
    expect(r.log.adaptations).toHaveLength(1)
    expect(r.provider.api.messages).toHaveLength(r.log.turns)
  })
})

describe('stability signals', () => {
  it('derives undo rate, Correction-revert rate and reversals per tag from policy snapshots', async () => {
    const provider = scriptedProvider()
    const harness = await teachingHarness()
    cleanups.push(harness.cleanup)
    const chat = await createChat(harness.app)
    const r = new Replay(harness.app, provider, chat.id)

    await r.attempt({ tags: ['quorum'], outcome: 'partial' })
    await r.attempt({ tags: ['quorum'], outcome: 'partial' })
    await r.attempt({ tags: ['quorum'], outcome: 'solved' })
    await r.attempt({ tags: ['quorum'], outcome: 'solved' })
    const first = await r.attempt({ tags: ['votes'], outcome: 'partial', help: 'assisted' })
    await r.attempt({ tags: ['votes'], outcome: 'partial', help: 'assisted' })
    await r.correct(first, 'solved')
    await r.attempt({ tags: ['terms'], outcome: 'not_yet' })
    await r.attempt({ tags: ['terms'], outcome: 'not_yet' })
    const [termsMove] = await r.say('Next?')
    await undoAdaptation(r.app, r.chatId, termsMove!.id)

    const history = harness.learning.policy.history({ kind: 'chat', id: chat.id })
    expect(stabilitySignals(history)).toEqual({
      adaptations: 4,
      undone: 1,
      correctionReverts: 1,
      undoRate: 0.25,
      correctionRevertRate: 0.25,
      reversalsByTag: { quorum: 1, votes: 0, terms: 0 },
    })
  })
})
