import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createCardScheduler } from '../src/chat-cards'
import { sseResponse } from './chat/helpers'
import { harness } from './grounded-turns-harness'
import { CHAT_COMPLETIONS_URL, kimiChatReply } from './kimi/helpers'

const IDLE = 10 * 60_000

afterEach(() => {
  vi.unstubAllGlobals()
})

function script(replies: string[]): { prompts: string[] } {
  const seen = { prompts: [] as string[] }
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url !== CHAT_COMPLETIONS_URL) throw new Error(`unexpected fetch: ${url}`)
      seen.prompts.push(String(init?.body ?? ''))
      const reply = replies[Math.min(seen.prompts.length - 1, replies.length - 1)]!
      return sseResponse(kimiChatReply(reply))
    }),
  )
  return seen
}

async function setup() {
  const context = await harness('kimi')
  const [account] = await context.session.listAccounts()
  const held = { provider: account!.provider, account: account!.key, model: 'k3' }
  const project = context.learning.createProject({
    title: 'Python',
    goal: 'learn python',
    path: [],
    nextStep: null,
  })
  const chat = context.learning.createChat(project.id)
  context.learning.commitTurn(chat.id, 'I want to script my backups', { ...held, text: 'Okay.' })
  let at = Date.now()
  const scheduler = createCardScheduler({
    learning: context.learning,
    session: context.session,
    now: () => at,
    idleMs: IDLE,
  })
  return {
    ...context,
    held,
    project,
    chat,
    scheduler,
    advance: (ms: number) => {
      at += ms
    },
  }
}

describe('chat card scheduler', () => {
  it('builds a card after the chat goes idle and not again while nothing changed', async () => {
    const t = await setup()
    const seen = script(['{"card": "Learner scripts their backups."}'])
    await t.scheduler.sweep()
    expect(seen.prompts).toHaveLength(0)
    t.advance(IDLE + 1000)
    await t.scheduler.sweep()
    expect(seen.prompts).toHaveLength(1)
    expect(t.learning.chatCards.forChat(t.chat.id)).toMatchObject({
      text: 'Learner scripts their backups.',
      provider: t.held.provider,
      account: t.held.account,
      fresh: true,
    })
    await t.scheduler.sweep()
    expect(seen.prompts).toHaveLength(1)
  })

  it('skips the build while the chat account is signed out and builds once it is back', async () => {
    const t = await setup()
    const seen = script(['{"card": "Backups."}'])
    const stored = t.store.listAuthCredentials(t.held.provider)
    for (const row of stored) t.store.deleteAuthCredential(row.id, 'removed')
    t.advance(IDLE + 1000)
    await t.scheduler.sweep()
    expect(seen.prompts).toHaveLength(0)
    expect(t.learning.chatCards.forChat(t.chat.id)).toBeUndefined()
    for (const row of stored) t.store.upsertAuthCredential(row.provider, row.credential)
    await t.scheduler.sweep()
    expect(t.learning.chatCards.forChat(t.chat.id)?.fresh).toBe(true)
  })

  it('rebuilds from the raw messages and never shows the model the previous card', async () => {
    const t = await setup()
    const seen = script(['{"card": "PREVIOUS-CARD-TEXT"}', '{"card": "Newer."}'])
    t.advance(IDLE + 1000)
    await t.scheduler.sweep()
    t.learning.commitTurn(t.chat.id, 'now cron jobs', { ...t.held, text: 'Use crontab.' })
    t.advance(IDLE + 1000)
    await t.scheduler.sweep()
    expect(seen.prompts).toHaveLength(2)
    expect(seen.prompts[1]).toContain('now cron jobs')
    expect(seen.prompts[1]).toContain('I want to script my backups')
    expect(seen.prompts[1]).not.toContain('PREVIOUS-CARD-TEXT')
    expect(t.learning.chatCards.forChat(t.chat.id)?.text).toBe('Newer.')
  })

  it('assigns the first card a thread other chats use, or leaves it unsorted', async () => {
    const t = await setup()
    const other = t.learning.createChat(t.project.id)
    t.learning.commitTurn(other.id, 'leetcode', { ...t.held, text: 'Sure.' })
    t.learning.chatCards.setThread(other.id, 'Interviews')
    const seen = script(['{"card": "Backups.", "thread": "Interviews"}'])
    t.advance(IDLE + 1000)
    await t.scheduler.sweep()
    expect(seen.prompts[0]).toContain('Interviews')
    expect(t.learning.chatCards.threadOf(t.chat.id)).toBe('Interviews')

    const fresh = t.learning.createChat(t.project.id)
    t.learning.commitTurn(fresh.id, 'gardening?', { ...t.held, text: 'Sure.' })
    script(['{"card": "Gardening.", "thread": null}'])
    t.advance(IDLE + 1000)
    await t.scheduler.sweep()
    expect(t.learning.chatCards.forChat(fresh.id)).toBeDefined()
    expect(t.learning.chatCards.threadOf(fresh.id)).toBeNull()
  })

  it('builds at most three cards per sweep so a backfill trickles', async () => {
    const t = await setup()
    for (const text of ['one', 'two', 'three']) {
      const chat = t.learning.createChat(t.project.id)
      t.learning.commitTurn(chat.id, text, { ...t.held, text: 'Sure.' })
    }
    const seen = script(['{"card": "A card."}'])
    t.advance(IDLE + 1000)
    await t.scheduler.sweep()
    expect(seen.prompts).toHaveLength(3)
    await t.scheduler.sweep()
    expect(seen.prompts).toHaveLength(4)
  })
})
