import { selectGroundingExcerpts } from '@moko/learning/grounding'
import type { StoredSourcePassage } from '@moko/learning/grounding'
import { describe, expect, it } from 'vite-plus/test'

import { isGroundingEligible } from '../src/grounding/policy'

describe('isGroundingEligible (#97)', () => {
  it('allows only Sign in with ChatGPT and Kimi For Coding api keys', () => {
    expect(isGroundingEligible('openai', 'oauth')).toBe(true)
    expect(isGroundingEligible('kimi-coding', 'api_key')).toBe(true)
    expect(isGroundingEligible('openai', 'api_key')).toBe(false)
    expect(isGroundingEligible('kimi-coding', 'oauth')).toBe(false)
    expect(isGroundingEligible('anthropic', 'oauth')).toBe(false)
    expect(isGroundingEligible('anthropic', 'api_key')).toBe(false)
    expect(isGroundingEligible('openai-codex', 'oauth')).toBe(false)
    expect(isGroundingEligible('groq', 'api_key')).toBe(false)
  })
})

const PASSAGES: StoredSourcePassage[] = [
  {
    id: 'p1',
    sourceId: 'src-a',
    sourceName: 'Notes',
    text: 'Quorum reads need a majority of replicas.',
  },
  {
    id: 'p2',
    sourceId: 'src-b',
    sourceName: 'Paper',
    text: 'Stale reads happen when a follower lags.',
    page: 3,
  },
  {
    id: 'p3',
    sourceId: 'src-a',
    sourceName: 'Notes',
    text: 'Unrelated gardening tips for tomatoes.',
  },
  {
    id: 'p4',
    sourceId: 'src-c',
    sourceName: 'Short',
    text: 'stale',
  },
]

describe('selectGroundingExcerpts rank (#97)', () => {
  it('ranks by lexical overlap, keeps original objects, and packs under budget', () => {
    const selected = selectGroundingExcerpts(PASSAGES, 'stale reads follower', 80)
    expect(selected.map((passage) => passage.text)).toEqual([
      'Stale reads happen when a follower lags.',
      'stale',
    ])
    expect(selected[0]).toBe(PASSAGES[1])
    expect(selected[0]?.page).toBe(3)
  })

  it('breaks score ties by input order and skips zero-score when query has tokens', () => {
    const tied: StoredSourcePassage[] = [
      { id: 't1', sourceId: '1', sourceName: 'A', text: 'alpha beta' },
      { id: 't2', sourceId: '2', sourceName: 'B', text: 'beta gamma' },
      { id: 't3', sourceId: '3', sourceName: 'C', text: 'zzz' },
    ]
    expect(selectGroundingExcerpts(tied, 'beta', 1000).map((passage) => passage.sourceId)).toEqual([
      '1',
      '2',
    ])
  })

  it('drops stopwords and returns nothing without informative query tokens', () => {
    expect(selectGroundingExcerpts(PASSAGES, 'what is the of a', 1000)).toEqual([])
    expect(selectGroundingExcerpts(PASSAGES, 'hello there please', 1000)).toEqual([])
  })

  it('does not match Project-goal vocabulary when it is absent from the message', () => {
    const goalHeavy: StoredSourcePassage[] = [
      {
        id: 'g1',
        sourceId: 'g',
        sourceName: 'Goal notes',
        text: 'Distributed quorum voting nodes agree on commit.',
      },
    ]
    expect(selectGroundingExcerpts(goalHeavy, 'How is the weather in Lisbon today?', 1000)).toEqual(
      [],
    )
  })
})

describe('selectGroundingExcerpts budget (#97)', () => {
  it('respects a tight char budget without splitting passages', () => {
    const selected = selectGroundingExcerpts(PASSAGES, 'stale reads follower quorum', 40)
    expect(selected).toHaveLength(1)
    expect(selected[0]?.text).toBe('Stale reads happen when a follower lags.')
  })
})

describe('selectGroundingExcerpts withhold (#98)', () => {
  it('drops excluded solution passage ids before ranking', () => {
    const selected = selectGroundingExcerpts(PASSAGES, 'stale reads follower', 1000, {
      excludeIds: new Set(['p2']),
    })
    expect(selected.map((passage) => passage.id)).toEqual(['p1', 'p4'])
  })
})

describe('selectGroundingExcerpts oversized passages (#9)', () => {
  const filler = 'lorem ipsum dolor sit amet '.repeat(400)
  const oversized: StoredSourcePassage = {
    id: 'big1',
    sourceId: 'src-pdf',
    sourceName: 'Consensus paper',
    page: 12,
    text: `${filler}The quorum commitment protocol finalizes the ledger entry.`,
  }

  it('windows a match near the end of an oversized passage within the cap', () => {
    const selected = selectGroundingExcerpts([oversized], 'quorum commitment ledger', 6000)
    expect(selected).toHaveLength(1)
    const excerpt = selected[0]!
    expect(excerpt.text.length).toBeLessThanOrEqual(6000)
    expect(excerpt.text).toContain('quorum commitment protocol')
    expect(excerpt.id).toBe('big1')
    expect(excerpt.sourceId).toBe('src-pdf')
    expect(excerpt.sourceName).toBe('Consensus paper')
    expect(excerpt.page).toBe(12)
  })

  it('windows oversized passages to the remaining budget without exceeding the cap', () => {
    const ordinary: StoredSourcePassage = {
      id: 'small1',
      sourceId: 'src-notes',
      sourceName: 'Notes',
      text: 'Quorum basics in one line.',
    }
    const big: StoredSourcePassage = {
      id: 'big2',
      sourceId: 'src-pdf',
      sourceName: 'Consensus paper',
      text: `${'padding words here '.repeat(50)}quorum at the very end.`,
    }
    const selected = selectGroundingExcerpts([ordinary, big], 'quorum', 100)
    expect(selected.map((passage) => passage.id)).toEqual(['small1', 'big2'])
    expect(selected[0]).toBe(ordinary)
    const total = selected.reduce((sum, passage) => sum + passage.text.length, 0)
    expect(total).toBeLessThanOrEqual(100)
    expect(selected[1]?.text).toContain('quorum')
  })

  it('still withholds excluded oversized solution passages', () => {
    const selected = selectGroundingExcerpts([oversized], 'quorum commitment ledger', 6000, {
      excludeIds: new Set(['big1']),
    })
    expect(selected).toEqual([])
  })
})
