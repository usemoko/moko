import { describe, it } from 'vite-plus/test'

import { ChatEvent, ChatMessage } from '../src/index'
import {
  LearnerProfile,
  ProfileEntryCreate,
  ProfileEntryUpdate,
  ProfileSettingsUpdate,
} from '../src/learner-profile'
import { expectRejected, expectRoundTrip } from './roundtrip'

const noted = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'profile-entry',
  entryId: 'abc123def456',
  entryKind: 'stated',
  text: 'Writes Go services for a living',
  disclosure: true,
  undone: false,
} as const

describe('learner profile wire shapes (#140)', () => {
  it('round-trips a profile with stated, observed and merged entries', () => {
    expectRoundTrip(LearnerProfile, {
      paused: false,
      statedCap: 12,
      observedCap: 8,
      pruneRequired: false,
      entries: [
        {
          id: 'abc123def456',
          kind: 'stated',
          text: 'Writes Go services for a living',
          state: 'active',
          category: 'background',
          dialLink: { dial: 'guidance', level: 'worked_example' },
          evidence: [],
          createdAt: 1,
          freshAt: 1,
        },
        {
          id: 'def456abc123',
          kind: 'observed',
          text: 'Asks for a code example after prose',
          state: 'tentative',
          confidence: 'tentative',
          evidence: [
            { kind: 'message', chatId: 'c1', chatTitle: 'Raft', excerpt: 'show me code' },
            { kind: 'attempt', attemptId: 'a1', chatId: 'c1', chatTitle: 'Raft', excerpt: 'Q' },
          ],
          mergedFrom: [{ id: 'aaa111bbb222', kind: 'stated', text: 'Likes code' }],
          createdAt: 2,
          freshAt: 3,
        },
      ],
    })
  })

  it('rejects entry text that is blank or too long', () => {
    expectRejected(ProfileEntryCreate, { text: '  ' })
    expectRejected(ProfileEntryCreate, { text: 'x'.repeat(91) })
    expectRoundTrip(ProfileEntryCreate, { text: 'New to consensus' })
  })

  it('carries a Stated entry category and a dial link with a known level', () => {
    expectRoundTrip(ProfileEntryCreate, { text: 'New to consensus', category: 'background' })
    expectRoundTrip(ProfileEntryUpdate, { category: 'interest' })
    expectRejected(ProfileEntryCreate, { text: 'New to consensus', category: 'skill' })
    expectRejected(ProfileEntryCreate, {
      text: 'Worked steps first',
      dialLink: { dial: 'hint_start', level: 'worked_example' },
    })
  })

  it('accepts clearing a dial link and toggling the pause', () => {
    expectRoundTrip(ProfileEntryUpdate, { dialLink: null })
    expectRoundTrip(ProfileSettingsUpdate, { paused: true })
    expectRejected(ProfileSettingsUpdate, { paused: true, extra: 1 })
  })

  it('round-trips a noted frame and a persisted note on an assistant message', () => {
    expectRoundTrip(ChatEvent, { event: 'noted', data: noted })
    expectRoundTrip(ChatMessage, {
      role: 'assistant',
      text: 'Got it.',
      createdAt: 1,
      provider: 'anthropic',
      account: 'me',
      model: 'm',
      notes: [{ ...noted, undone: true }],
    })
  })

  it('rejects a noted frame that carries cited evidence', () => {
    expectRejected(ChatEvent, { event: 'noted', data: { ...noted, evidence: ['m1'] } })
  })
})
