import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { assistantReply, createChat, mockAnthropicApi, sseResponse } from './chat/helpers'
import type { AnthropicCalls } from './chat/helpers'
import { drainRefresh, refreshFocus, seedSubmittedAttempt } from './focus-helpers'
import { isGeneration } from './teaching/generation'
import { chatMessages, postTurn, teachingHarness, teachingPrompt } from './teaching/helpers'
import { getPolicy, removeOverride, setOverride } from './teaching/policy'
import {
  addStated,
  entryByText,
  notedFrame,
  profileSection,
  readProfile,
  replyWithNote,
  send,
  turnEvents,
} from './teaching/profile'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function harness() {
  const h = await teachingHarness()
  cleanups.push(h.cleanup)
  return h
}

const DAY = 86_400_000
const START = Date.parse('2026-01-01T00:00:00Z')

function replies(): Pick<AnthropicCalls, 'messages'> {
  const api = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Sure.')) })
  return {
    get messages() {
      return api.messages.filter((request) => !isGeneration(request))
    },
  }
}

async function promptAfterTurn(
  app: AgentApp,
  api: Pick<AnthropicCalls, 'messages'>,
): Promise<string> {
  const chat = await createChat(app)
  await postTurn(app, { chatId: chat.id, text: 'Explain quorums' })
  return teachingPrompt(api.messages.at(-1)!)
}

describe('Learner profile: Stated entries from Settings (#140)', () => {
  it('activates a Stated entry at once, renders it before the topic and traces its id', async () => {
    const api = replies()
    const { app } = await harness()
    const entry = await addStated(app, 'Five years writing Go services')
    expect(entry).toMatchObject({ kind: 'stated', state: 'active', evidence: [] })

    const chat = await createChat(app)
    await postTurn(app, { chatId: chat.id, text: 'Explain Raft leader election' })
    await postTurn(app, { chatId: chat.id, text: 'And log replication?' })

    const prompt = teachingPrompt(api.messages[1]!)
    expect(profileSection(prompt)).toContain('Five years writing Go services')
    expect(prompt.indexOf('Learner profile')).toBeLessThan(prompt.indexOf('Standalone topic'))
    const messages = await chatMessages(app, chat.id)
    expect(messages.at(-1)).toMatchObject({ trace: { profileEntryIds: [entry.id] } })
    expect((await readProfile(app)).entries.map(({ id }) => id)).toEqual([entry.id])
  })

  it('edits, reconfirms and deletes entries for real', async () => {
    const api = replies()
    const { app } = await harness()
    const entry = await addStated(app, 'New to SQL')
    const edited = await send(app, 'PATCH', `/profile/entries/${entry.id}`, {
      text: 'Comfortable with basic SQL',
    })
    expect(await edited.json()).toMatchObject({ id: entry.id, text: 'Comfortable with basic SQL' })
    expect((await send(app, 'POST', `/profile/entries/${entry.id}/confirm`)).status).toBe(200)
    expect(profileSection(await promptAfterTurn(app, api))).toContain('Comfortable with basic SQL')

    expect((await send(app, 'DELETE', `/profile/entries/${entry.id}`)).status).toBe(204)
    expect((await readProfile(app)).entries).toEqual([])
    expect(profileSection(await promptAfterTurn(app, api))).toBe('')
    expect((await send(app, 'DELETE', `/profile/entries/${entry.id}`)).status).toBe(404)
  })

  it('rejects blank or overlong text and unknown dial levels', async () => {
    const { app } = await harness()
    expect((await send(app, 'POST', '/profile/entries', { text: ' ' })).status).toBe(400)
    expect((await send(app, 'POST', '/profile/entries', { text: 'x'.repeat(91) })).status).toBe(400)
    const bad = await send(app, 'POST', '/profile/entries', {
      text: 'Wants worked examples',
      dialLink: { dial: 'guidance', level: 'nudge' },
    })
    expect(bad.status).toBe(400)
  })
})

describe('Learner profile: Stated entry categories', () => {
  it('stores a category from Settings, defaults it to preference and lets the learner change it', async () => {
    const { app } = await harness()
    const background = await addStated(
      app,
      'Five years writing Go services',
      undefined,
      'background',
    )
    expect(background).toMatchObject({ kind: 'stated', category: 'background' })
    const plain = await addStated(app, 'Likes short answers')
    expect(plain.category).toBe('preference')

    const edited = await send(app, 'PATCH', `/profile/entries/${plain.id}`, {
      category: 'interest',
    })
    expect(await edited.json()).toMatchObject({ id: plain.id, category: 'interest' })
    const bad = await send(app, 'POST', '/profile/entries', { text: 'x', category: 'skill' })
    expect(bad.status).toBe(400)
  })

  it('captures the category from the teaching note and never puts one on an Observed entry', async () => {
    mockAnthropicApi({
      messages: (_request, index) =>
        sseResponse(
          replyWithNote(
            'Ok.',
            index === 0
              ? {
                  kind: 'profile-entry',
                  entryKind: 'stated',
                  category: 'background',
                  text: 'Writes Go services at work',
                  quotes: ['I write Go services'],
                }
              : {
                  kind: 'profile-entry',
                  entryKind: 'observed',
                  category: 'background',
                  text: 'Asks for code after prose',
                  quotes: ['show code'],
                },
          ),
        ),
    })
    const { app } = await harness()
    const chat = await createChat(app)
    await turnEvents(app, { chatId: chat.id, text: 'I write Go services' })
    expect(
      notedFrame(await turnEvents(app, { chatId: chat.id, text: 'show code' })),
    ).toBeUndefined()
    expect((await readProfile(app)).entries).toEqual([
      expect.objectContaining({ text: 'Writes Go services at work', category: 'background' }),
    ])
  })
})

describe('Learner profile: dial link on Stated entries (#140)', () => {
  it('stores a dial link from Settings, including learner-only levels, and clears it', async () => {
    const { app } = await harness()
    const entry = await addStated(app, 'Skip check questions for me', {
      dial: 'questioning',
      level: 'none',
    })
    expect(entry.dialLink).toEqual({ dial: 'questioning', level: 'none' })
    const cleared = await send(app, 'PATCH', `/profile/entries/${entry.id}`, { dialLink: null })
    expect(await cleared.json()).not.toHaveProperty('dialLink')
  })

  it('captures a dial link from a quoted in-turn note on a Stated entry only', async () => {
    const link = { dial: 'guidance', level: 'worked_example' }
    mockAnthropicApi({
      messages: (_request, index) =>
        sseResponse(
          replyWithNote(
            'Will do.',
            index === 0
              ? {
                  kind: 'profile-entry',
                  entryKind: 'stated',
                  text: 'Wants a worked example first',
                  quotes: ['always start with a worked example'],
                  dialLink: link,
                }
              : {
                  kind: 'profile-entry',
                  entryKind: 'observed',
                  text: 'Likes worked examples',
                  quotes: ['worked example'],
                  dialLink: link,
                },
          ),
        ),
    })
    const { app } = await harness()
    const chat = await createChat(app)
    const text = 'Please always start with a worked example'
    expect(notedFrame(await turnEvents(app, { chatId: chat.id, text }))).toBeDefined()
    expect(notedFrame(await turnEvents(app, { chatId: chat.id, text }))).toBeUndefined()
    expect((await readProfile(app)).entries).toEqual([
      expect.objectContaining({ text: 'Wants a worked example first', dialLink: link }),
    ])
  })

  it('refuses a dial link on an Observed entry', async () => {
    mockAnthropicApi({
      messages: () =>
        sseResponse(
          replyWithNote('Ok.', {
            kind: 'profile-entry',
            entryKind: 'observed',
            text: 'Asks for code after prose',
            quotes: ['show code'],
          }),
        ),
    })
    const { app } = await harness()
    const chat = await createChat(app)
    await turnEvents(app, { chatId: chat.id, text: 'show code' })
    const entry = (await readProfile(app)).entries[0]!
    const response = await send(app, 'PATCH', `/profile/entries/${entry.id}`, {
      dialLink: { dial: 'depth', level: 'stepwise' },
    })
    expect(response.status).toBe(400)
  })
})

describe('Learner profile: staleness (#140)', () => {
  it('lets Stated entries go stale after 180 days and returns them on reconfirm', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(START)
    const api = replies()
    const { app } = await harness()
    const entry = await addStated(app, 'New to consensus')

    vi.setSystemTime(START + 179 * DAY)
    expect(profileSection(await promptAfterTurn(app, api))).toContain('New to consensus')

    vi.setSystemTime(START + 181 * DAY)
    expect(entryByText(await readProfile(app), 'New to consensus')).toMatchObject({
      state: 'stale',
    })
    expect(profileSection(await promptAfterTurn(app, api))).toBe('')

    await send(app, 'POST', `/profile/entries/${entry.id}/confirm`)
    expect(entryByText(await readProfile(app), 'New to consensus')).toMatchObject({
      state: 'active',
    })
    expect(profileSection(await promptAfterTurn(app, api))).toContain('New to consensus')
  })

  it('lets Observed entries go stale after 90 days without fresh evidence', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(START)
    mockAnthropicApi({
      messages: () =>
        sseResponse(
          replyWithNote('Ok.', {
            kind: 'profile-entry',
            entryKind: 'observed',
            text: 'Asks for code after prose',
            quotes: ['code'],
          }),
        ),
    })
    const { app } = await harness()
    await turnEvents(app, { chatId: (await createChat(app)).id, text: 'code?' })
    vi.setSystemTime(START + 30 * DAY)
    await turnEvents(app, { chatId: (await createChat(app)).id, text: 'code!' })
    expect((await readProfile(app)).entries[0]).toMatchObject({ state: 'active' })

    vi.setSystemTime(START + 119 * DAY)
    expect((await readProfile(app)).entries[0]).toMatchObject({ state: 'active' })
    vi.setSystemTime(START + 121 * DAY)
    expect((await readProfile(app)).entries[0]).toMatchObject({ state: 'stale' })
  })
})

describe('Learner profile: caps (#140)', () => {
  it('asks to prune over the Stated cap and keeps rendering every Stated entry until pruned', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const api = replies()
    const { app } = await harness()
    for (let i = 1; i <= 13; i += 1) {
      vi.setSystemTime(START + i * 1000)
      await addStated(app, `Stated fact ${String.fromCharCode(96 + i)}`)
    }
    const profile = await readProfile(app)
    expect(profile).toMatchObject({ statedCap: 12, pruneRequired: true })
    expect(profile.entries).toHaveLength(13)
    const lines = profileSection(await promptAfterTurn(app, api))
      .split('\n')
      .filter((line) => line.startsWith('- ['))
    expect(lines).toHaveLength(13)
    expect(lines[0]).toMatch(/Stated fact m$/u)
    expect(lines.at(-1)).toMatch(/Stated fact a$/u)
  })

  it('replaces the oldest Observed entry over the Observed cap', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    mockAnthropicApi({
      messages: (_request, index) =>
        sseResponse(
          replyWithNote('Ok.', {
            kind: 'profile-entry',
            entryKind: 'observed',
            text: `Observed pattern ${String.fromCharCode(97 + index)}`,
            quotes: ['pattern'],
          }),
        ),
    })
    const { app } = await harness()
    const chat = await createChat(app)
    for (let i = 0; i < 9; i += 1) {
      vi.setSystemTime(START + i * 1000)
      await turnEvents(app, { chatId: chat.id, text: 'a pattern again' })
    }
    const texts = (await readProfile(app)).entries.map(({ text }) => text)
    expect(texts).toHaveLength(8)
    expect(texts).not.toContain('Observed pattern a')
    expect(texts).toContain('Observed pattern i')
  })
})

describe('Learner profile: global pause (#140)', () => {
  it('stops sending entries while paused, keeps collecting them, and resumes', async () => {
    const api = mockAnthropicApi({
      messages: () =>
        sseResponse(
          replyWithNote('Ok.', {
            kind: 'profile-entry',
            entryKind: 'stated',
            text: 'Writes Go services',
            quotes: ['write Go'],
          }),
        ),
    })
    const { app } = await harness()
    await addStated(app, 'New to consensus')
    const paused = await send(app, 'PATCH', '/profile', { paused: true })
    expect(await paused.json()).toMatchObject({ paused: true })

    const chat = await createChat(app)
    const events = await turnEvents(app, { chatId: chat.id, text: 'I write Go' })
    expect(profileSection(teachingPrompt(api.messages[0]!))).toBe('')
    expect(JSON.stringify(api.messages[0]!.body)).not.toContain('New to consensus')
    expect(notedFrame(events)).toBeDefined()
    expect((await chatMessages(app, chat.id))[1]).toMatchObject({
      trace: { profileEntryIds: [] },
    })
    expect((await readProfile(app)).entries.map(({ text }) => text)).toEqual(
      expect.arrayContaining(['New to consensus', 'Writes Go services']),
    )

    await send(app, 'PATCH', '/profile', { paused: false })
    await turnEvents(app, { chatId: chat.id, text: 'Again' })
    expect(profileSection(teachingPrompt(api.messages[1]!))).toContain('New to consensus')
  })
})

describe('Learner profile is never learning evidence (#140)', () => {
  it('stays out of Focus refresh requests and Focus tools', async () => {
    const api = replies()
    const { app, learning } = await harness()
    await addStated(app, 'Already knows Raft inside out')
    const chat = await createChat(app)
    seedSubmittedAttempt({
      learning,
      chatId: chat.id,
      problemId: '11111111-1111-4111-8111-111111111111',
      statement: 'Elect a leader',
      response: 'Highest term wins',
    })
    await drainRefresh((await refreshFocus(app, chat.id)).events)

    expect(api.messages).toHaveLength(1)
    const body = JSON.stringify(api.messages[0]!.body)
    expect(body).not.toContain('Already knows Raft inside out')
    expect(body).not.toContain('Learner profile')
    expect(body).not.toContain('record_teaching_note')
  })
})

interface DialView {
  dial: string
  level: string
  source: string
  citedIds: string[]
  locked: boolean
}

function questioning(view: { dials: DialView[] }): DialView {
  return view.dials.find(({ dial }) => dial === 'questioning')!
}

describe('Learner profile: dial link precedence (#140)', () => {
  it('applies an active Stated dial link in every scope below Learner overrides', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(START)
    const api = replies()
    const { app } = await harness()
    const entry = await addStated(app, 'Quiz me a lot', { dial: 'questioning', level: 'high' })
    const chat = await createChat(app)
    const scope = `/chats/${chat.id}`

    expect(questioning((await getPolicy(app, scope)).body)).toMatchObject({
      level: 'high',
      source: 'profile',
      citedIds: [entry.id],
      locked: true,
    })
    await postTurn(app, { chatId: chat.id, text: 'Explain quorums' })
    expect(teachingPrompt(api.messages.at(-1)!)).toContain(
      'Ask a focused check question before explaining and another after each key point.',
    )

    await setOverride(app, scope, { dial: 'questioning', level: 'none' })
    expect(questioning((await getPolicy(app, scope)).body)).toMatchObject({
      level: 'none',
      source: 'learner',
    })
    await removeOverride(app, scope, 'questioning')
    expect(questioning((await getPolicy(app, scope)).body)).toMatchObject({ source: 'profile' })

    await send(app, 'PATCH', '/profile', { paused: true })
    expect(questioning((await getPolicy(app, scope)).body)).toMatchObject({
      level: 'low',
      source: 'default',
    })
    await send(app, 'PATCH', '/profile', { paused: false })

    vi.setSystemTime(START + 181 * DAY)
    expect(questioning((await getPolicy(app, scope)).body)).toMatchObject({ source: 'default' })
    await send(app, 'POST', `/profile/entries/${entry.id}/confirm`)
    expect(questioning((await getPolicy(app, scope)).body)).toMatchObject({ source: 'profile' })

    await send(app, 'PATCH', `/profile/entries/${entry.id}`, { dialLink: null })
    expect(questioning((await getPolicy(app, scope)).body)).toMatchObject({ source: 'default' })
  })
})
