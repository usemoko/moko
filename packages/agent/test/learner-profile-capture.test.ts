import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { assistantReply, createChat, mockAnthropicApi, sseResponse } from './chat/helpers'
import type { MessagesRequest } from './chat/helpers'
import {
  chatMessages,
  oneTool,
  practiceProblemId,
  teachingHarness,
  teachingPrompt,
  toolUseReply,
} from './teaching/helpers'
import {
  entryByText,
  notedFrame,
  profileSection,
  readProfile,
  replyWithNote,
  replyWithNotes,
  send,
  turnEvents,
} from './teaching/profile'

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

function scripted(replies: ((request: MessagesRequest) => Response)[]) {
  return mockAnthropicApi({ messages: (request, index) => replies[index]!(request) })
}

const stated = (text: string, quotes: string[], extra: Record<string, unknown> = {}) => ({
  kind: 'profile-entry',
  entryKind: 'stated',
  text,
  quotes,
  ...extra,
})

const observed = (text: string, quotes: string[], extra: Record<string, unknown> = {}) => ({
  kind: 'profile-entry',
  entryKind: 'observed',
  text,
  quotes,
  ...extra,
})

async function createProject(app: AgentApp, title: string): Promise<string> {
  const response = await send(app, 'POST', '/projects', {
    title,
    goal: 'Implement it',
    path: ['Read'],
    nextStep: null,
  })
  return ((await response.json()) as { id: string }).id
}

describe('Learner profile capture via the teaching note (#140)', () => {
  it('records a quoted Stated entry with a Noted frame, disclosure once, and keeps the reply', async () => {
    scripted([
      () =>
        sseResponse(
          replyWithNote('Great, I will lean on Go.', stated('Writes Go services', ['Go services'])),
        ),
      () =>
        sseResponse(
          replyWithNote('Noted.', stated('Prefers short answers', ['keep answers short'])),
        ),
    ])
    const { app } = await harness()
    const chat = await createChat(app)

    const first = await turnEvents(app, {
      chatId: chat.id,
      text: 'I mostly write Go services at work',
    })
    const names = first.map(({ event }) => event)
    expect(names.indexOf('noted')).toBeLessThan(names.indexOf('done'))
    expect(JSON.parse(first.at(-1)!.data)).toMatchObject({ text: 'Great, I will lean on Go.' })
    const noted = notedFrame(first)!
    expect(noted).toMatchObject({
      kind: 'profile-entry',
      entryKind: 'stated',
      text: 'Writes Go services',
      disclosure: true,
    })
    expect(noted).not.toHaveProperty('quotes')

    const second = await turnEvents(app, { chatId: chat.id, text: 'Please keep answers short' })
    expect(notedFrame(second)).toMatchObject({ text: 'Prefers short answers', disclosure: false })

    const profile = await readProfile(app)
    expect(entryByText(profile, 'Writes Go services')).toMatchObject({
      kind: 'stated',
      state: 'active',
      evidence: [
        { kind: 'message', chatId: chat.id, excerpt: 'I mostly write Go services at work' },
      ],
    })
    const messages = await chatMessages(app, chat.id)
    expect(messages[1]).toMatchObject({ noted: { noteId: noted.noteId } })
  })

  it('undoes a Noted entry in one request and marks the persisted note undone', async () => {
    scripted([() => sseResponse(replyWithNote('Ok.', stated('Writes Go services', ['write Go'])))])
    const { app } = await harness()
    const chat = await createChat(app)
    const noted = notedFrame(await turnEvents(app, { chatId: chat.id, text: 'I write Go' }))!

    const undo = await send(app, 'DELETE', `/profile/notes/${String(noted.noteId)}`)
    expect(undo.status).toBe(200)
    expect(((await undo.json()) as { entries: unknown[] }).entries).toEqual([])
    expect((await chatMessages(app, chat.id))[1]).toMatchObject({ noted: { undone: true } })
    expect((await send(app, 'DELETE', `/profile/notes/${String(noted.noteId)}`)).status).toBe(404)
  })

  it('drops a note whose quote is not in the learner messages, without failing the turn', async () => {
    scripted([
      () => sseResponse(replyWithNote('Sure.', stated('Writes Rust daily', ['I write Rust']))),
    ])
    const { app } = await harness()
    const chat = await createChat(app)
    const events = await turnEvents(app, { chatId: chat.id, text: 'Explain ownership' })
    expect(notedFrame(events)).toBeUndefined()
    expect(events.at(-1)!.event).toBe('done')
    expect((await readProfile(app)).entries).toEqual([])
  })

  it('accepts only one teaching note per turn', async () => {
    scripted([
      () =>
        sseResponse(
          replyWithNotes('Ok.', [
            stated('Writes Go services', ['write Go']),
            stated('Prefers short answers', ['short']),
          ]),
        ),
    ])
    const { app } = await harness()
    const chat = await createChat(app)
    await turnEvents(app, { chatId: chat.id, text: 'I write Go, keep it short' })
    expect((await readProfile(app)).entries.map(({ text }) => text)).toEqual(['Writes Go services'])
  })

  it('offers the teaching note on every chat turn mode alongside the mode tools', async () => {
    let attemptId = ''
    const api = scripted([
      () => sseResponse(assistantReply('Hi.')),
      () =>
        sseResponse(
          toolUseReply([
            {
              name: 'propose_practice_problem',
              input: { statement: 'What is 2+2?', solution: 'four-x' },
            },
            {
              name: 'teaching_note',
              input: {
                kind: 'profile-entry',
                entryKind: 'stated',
                text: 'Wants harder problems',
                quotes: ['practice problem'],
              },
            },
          ]),
        ),
      () => sseResponse(oneTool('record_clarification', { text: 'Whole numbers only.' })),
      () => sseResponse(oneTool('give_attempt_feedback', { attemptId, text: 'Right.' })),
    ])
    const { app } = await harness()
    const chat = await createChat(app)
    await turnEvents(app, { chatId: chat.id, text: 'Hello' })
    await turnEvents(app, { chatId: chat.id, action: 'practice' })
    const problemId = await practiceProblemId(app, chat.id)
    await turnEvents(app, { chatId: chat.id, text: 'What counts as a number here?' })
    const submitted = await send(app, 'POST', `/chats/${chat.id}/practice/${problemId}`, {
      action: 'submit',
      response: 'Four.',
    })
    attemptId = ((await submitted.json()) as { attempt: { id: string } }).attempt.id
    await turnEvents(app, { chatId: chat.id, action: 'feedback', problemId })

    expect(api.messages).toHaveLength(4)
    expect(entryByText(await readProfile(app), 'Wants harder problems')).toBeDefined()
    for (const request of api.messages) {
      const tools = (request.body.tools as { name: string }[]).map(({ name }) => name)
      expect(tools).toContain('teaching_note')
    }
  })
})

describe('Observed entries: confidence and activation (#140)', () => {
  it('stays tentative from one chat and becomes active once seen in a second chat', async () => {
    let entryId = ''
    const api = scripted([
      () =>
        sseResponse(
          replyWithNote('Here is code.', observed('Asks for code after prose', ['show me code'])),
        ),
      () => sseResponse(assistantReply('Ok.')),
      () =>
        sseResponse(
          replyWithNote(
            'Code:',
            observed('Asks for code after prose', ['code please'], { entryId }),
          ),
        ),
      () => sseResponse(assistantReply('Ok.')),
    ])
    const { app } = await harness()
    const a = await createChat(app)
    await turnEvents(app, { chatId: a.id, text: 'Can you show me code for that?' })
    const tentative = entryByText(await readProfile(app), 'Asks for code after prose')!
    expect(tentative).toMatchObject({
      kind: 'observed',
      state: 'tentative',
      confidence: 'tentative',
    })
    entryId = tentative.id

    await turnEvents(app, { chatId: a.id, text: 'Next topic' })
    expect(profileSection(teachingPrompt(api.messages[1]!))).toMatch(
      /observed, tentative \(do not adapt yet\): Asks for code after prose/u,
    )

    const b = await createChat(app)
    const reinforced = await turnEvents(app, { chatId: b.id, text: 'Code please' })
    expect(notedFrame(reinforced)).toMatchObject({ kind: 'profile-evidence', entryId })
    const supported = entryByText(await readProfile(app), 'Asks for code after prose')!
    expect(supported).toMatchObject({ state: 'active', confidence: 'supported' })
    expect(new Set(supported.evidence.map(({ chatId }) => chatId))).toEqual(new Set([a.id, b.id]))

    await turnEvents(app, { chatId: b.id, text: 'Go on' })
    expect(profileSection(teachingPrompt(api.messages[3]!))).toContain(
      'observed: Asks for code after prose',
    )
  })

  it('drops an Observed entry when every chat it cites is deleted, but keeps Stated entries', async () => {
    scripted([
      () => sseResponse(replyWithNote('Ok.', observed('Asks for code after prose', ['code']))),
      () => sseResponse(replyWithNote('Ok.', stated('Writes Go services', ['write Go']))),
    ])
    const { app } = await harness()
    const chat = await createChat(app)
    await turnEvents(app, { chatId: chat.id, text: 'Show code' })
    await turnEvents(app, { chatId: chat.id, text: 'I write Go' })
    await send(app, 'DELETE', `/chats/${chat.id}`)
    expect((await readProfile(app)).entries.map(({ text }) => text)).toEqual(['Writes Go services'])
  })
})

describe('Outbound wording validation (#140)', () => {
  it('drops entries naming a Project, a Project source or copying 8+ words of a cited message', async () => {
    const learner =
      'I keep mixing up how the leader sends heartbeats to every follower node in the cluster'
    scripted([
      () => sseResponse(replyWithNote('Ok.', stated('Working on Raft Lab project', ['leader']))),
      () => sseResponse(replyWithNote('Ok.', stated('Read Consensus Notes already', ['leader']))),
      () =>
        sseResponse(
          replyWithNote(
            'Ok.',
            observed('Mixes up how the leader sends heartbeats to every follower node', ['mixing']),
          ),
        ),
      () =>
        sseResponse(replyWithNote('Ok.', observed('Mixes up leader heartbeat timing', ['mixing']))),
    ])
    const { app } = await harness()
    const projectId = await createProject(app, 'Raft Lab')
    const source = await send(app, 'POST', `/projects/${projectId}/sources`, {
      kind: 'text',
      name: 'Consensus Notes',
      text: 'Leaders send heartbeats.',
    })
    expect(source.status).toBe(201)
    const chat = await createChat(app)
    for (const _ of [1, 2, 3]) {
      const events = await turnEvents(app, { chatId: chat.id, text: learner })
      expect(notedFrame(events)).toBeUndefined()
    }
    await turnEvents(app, { chatId: chat.id, text: learner })
    expect((await readProfile(app)).entries.map(({ text }) => text)).toEqual([
      'Mixes up leader heartbeat timing',
    ])
  })
})

describe('Dismissal and merge (#140)', () => {
  it('does not infer a dismissed Observed entry again and refuses to dismiss Stated entries', async () => {
    scripted([
      () => sseResponse(replyWithNote('Ok.', observed('Asks for code after prose', ['code']))),
      () => sseResponse(replyWithNote('Ok.', observed('asks for code, after prose', ['code']))),
    ])
    const { app } = await harness()
    const chat = await createChat(app)
    await turnEvents(app, { chatId: chat.id, text: 'Show code' })
    const entry = (await readProfile(app)).entries[0]!
    expect((await send(app, 'POST', `/profile/entries/${entry.id}/dismiss`)).status).toBe(204)
    const again = await turnEvents(app, { chatId: chat.id, text: 'More code' })
    expect(notedFrame(again)).toBeUndefined()
    expect((await readProfile(app)).entries).toEqual([])

    const statedEntry = await send(app, 'POST', '/profile/entries', { text: 'New to Go' })
    const { id } = (await statedEntry.json()) as { id: string }
    expect((await send(app, 'POST', `/profile/entries/${id}/dismiss`)).status).toBe(409)
  })

  it('merges two rendered entries into one cited Observed entry and undoes the merge', async () => {
    let ids: string[] = []
    scripted([
      () => sseResponse(replyWithNote('Ok.', observed('Wants worked examples first', ['example']))),
      () =>
        sseResponse(
          replyWithNote('Ok.', {
            kind: 'profile-merge',
            entryIds: ids,
            text: 'New to SQL but handles joins with an example first',
          }),
        ),
      () =>
        sseResponse(
          replyWithNote('Ok.', {
            kind: 'profile-merge',
            entryIds: ids,
            text: 'Second merge attempt',
          }),
        ),
    ])
    const { app } = await harness()
    const statedEntry = (await (
      await send(app, 'POST', '/profile/entries', { text: 'New to SQL' })
    ).json()) as { id: string }
    const chat = await createChat(app)
    await turnEvents(app, { chatId: chat.id, text: 'An example please' })
    const observedEntry = entryByText(await readProfile(app), 'Wants worked examples first')!
    ids = [statedEntry.id, observedEntry.id]

    const merged = notedFrame(await turnEvents(app, { chatId: chat.id, text: 'Joins now' }))!
    expect(merged).toMatchObject({ kind: 'profile-merge', entryKind: 'observed' })
    const profile = await readProfile(app)
    expect(profile.entries).toHaveLength(1)
    expect(profile.entries[0]).toMatchObject({
      kind: 'observed',
      state: 'active',
      text: 'New to SQL but handles joins with an example first',
      mergedFrom: [
        { id: statedEntry.id, kind: 'stated', text: 'New to SQL' },
        { id: observedEntry.id, kind: 'observed', text: 'Wants worked examples first' },
      ],
    })
    expect(profile.entries[0]!.evidence).toHaveLength(1)

    const undo = await send(app, 'POST', `/profile/entries/${String(merged.entryId)}/unmerge`)
    expect(undo.status).toBe(200)
    expect(
      ((await undo.json()) as { entries: { id: string }[] }).entries.map(({ id }) => id),
    ).toEqual([statedEntry.id, observedEntry.id])
    expect((await chatMessages(app, chat.id))[3]).toMatchObject({ noted: { undone: true } })
  })

  it('drops a merge citing entries not shown in this turn', async () => {
    scripted([
      () =>
        sseResponse(
          replyWithNote('Ok.', {
            kind: 'profile-merge',
            entryIds: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'],
            text: 'Merged',
          }),
        ),
    ])
    const { app } = await harness()
    const chat = await createChat(app)
    expect(notedFrame(await turnEvents(app, { chatId: chat.id, text: 'Hi' }))).toBeUndefined()
  })
})
