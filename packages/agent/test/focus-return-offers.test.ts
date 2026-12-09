import { deriveReturnOffers } from '@moko/learning/return-offers'
import type { ScopeAttempt, ScopeTagState } from '@moko/learning/scope-state'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createChat } from './chat/helpers'
import { Replay, scriptedProvider } from './teaching/adaptation'
import { teachingHarness } from './teaching/helpers'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()))
})

function attempt(id: string, outcome: ScopeAttempt['outcome']): ScopeAttempt {
  return {
    attemptId: id,
    problemId: `p-${id}`,
    help: 'independent',
    outcome,
    corrected: false,
    reused: false,
  }
}

function tag(name: string, outcomes: ScopeAttempt['outcome'][]): ScopeTagState {
  return {
    tag: name,
    attempts: outcomes.map((outcome, index) => attempt(`${name}-${index}`, outcome)),
    checks: [],
  }
}

describe('deriveReturnOffers', () => {
  it('offers a tag where 2 of the latest 3 attempts were partial or not yet', () => {
    expect(deriveReturnOffers([tag('a', ['solved', 'partial', 'not_yet'])], ['b'])).toEqual([
      { tag: 'a', attemptIds: ['a-1', 'a-2'] },
    ])
  })

  it('offers nothing while the learner is still on that tag', () => {
    expect(deriveReturnOffers([tag('a', ['partial', 'not_yet'])], ['a'])).toEqual([])
  })

  it('stops offering once later attempts are no longer a Sticking point', () => {
    expect(deriveReturnOffers([tag('a', ['partial', 'not_yet', 'solved', 'solved'])], [])).toEqual(
      [],
    )
  })

  it('ignores unknown outcomes and caps offers at two', () => {
    const states = [
      tag('a', ['unknown', 'unknown', 'partial']),
      tag('b', ['partial', 'partial']),
      tag('c', ['not_yet', 'not_yet']),
      tag('d', ['partial', 'not_yet']),
    ]
    expect(deriveReturnOffers(states, []).map((offer) => offer.tag)).toEqual(['b', 'c'])
  })
})

describe('Focus recap return offers', () => {
  it('derives an offer for a Sticking point after the learner moves on, without a date', async () => {
    const harness = await teachingHarness()
    cleanups.push(harness.cleanup)
    const chat = await createChat(harness.app)
    const r = new Replay(harness.app, scriptedProvider(), chat.id)

    const first = await r.attempt({ tags: ['recursion'], outcome: 'partial' })
    const second = await r.attempt({ tags: ['recursion'], outcome: 'not_yet' })

    const read = async () => {
      const response = await harness.app.request(`http://127.0.0.1/chats/${chat.id}/focus`)
      expect(response.status).toBe(200)
      const body = (await response.json()) as { focus: Record<string, unknown> }
      return body.focus.returnOffers
    }
    expect(await read()).toBeUndefined()

    await r.attempt({ tags: ['closures'], outcome: 'solved' })
    expect(await read()).toEqual([{ tag: 'recursion', attemptIds: [first, second] }])
  })
})
