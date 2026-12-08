import { type } from 'arktype'
import { describe, expect, it } from 'vite-plus/test'

import {
  AdaptationNote,
  ChatAdaptationPayload,
  ChatConfirmationRequiredPayload,
  ChatDeltaPayload,
  ChatDonePayload,
  ChatErrorPayload,
  ChatEvent,
  ChatHintOfferedPayload,
  ChatPracticePayload,
  ChatSolutionSeenPayload,
  LoginAuthUrlPayload,
  LoginDeviceCodePayload,
  LoginDonePayload,
  LoginErrorPayload,
  LoginEvent,
  LoginPastePayload,
  LoginProgressPayload,
  LoginSelectPayload,
  ProviderAccount,
} from '../src/index'
import { expectRejected, expectRoundTrip } from './roundtrip'

describe('chat SSE events', () => {
  it('round-trips a delta frame', () => {
    const sample = { event: 'delta', data: { text: 'Hello' } } as const
    expectRoundTrip(ChatEvent, sample)
    const parsed = ChatEvent(sample)
    if (parsed instanceof type.errors) throw new Error('delta rejected')
    expect(parsed.event).toBe('delta')
    expect(parsed.data.text).toBe('Hello')
  })

  it('round-trips a done frame with full attribution', () => {
    const sample = {
      event: 'done',
      data: {
        text: 'Full reply.',
        provider: 'anthropic',
        account: 'user@example.com',
        model: 'claude-sonnet-4-5',
      },
    } as const
    expectRoundTrip(ChatEvent, sample)
  })

  it('round-trips an error frame', () => {
    const sample = { event: 'error', data: { message: 'credential rejected' } } as const
    expectRoundTrip(ChatEvent, sample)
  })

  it('round-trips a practice frame without a solution key', () => {
    const sample = {
      event: 'practice',
      data: {
        id: '11111111-1111-4111-8111-111111111111',
        statement: 'What is 2+2?',
      },
    } as const
    expectRoundTrip(ChatEvent, sample)
    expectRoundTrip(ChatPracticePayload, sample.data)
    expectRejected(ChatPracticePayload, {
      id: sample.data.id,
      statement: sample.data.statement,
      solution: 'must not appear on the wire',
    })
    expectRejected(ChatEvent, {
      event: 'practice',
      data: {
        id: sample.data.id,
        statement: sample.data.statement,
        solution: 'must not appear on the wire',
      },
    })
    expectRejected(ChatEvent, {
      event: 'practice',
      data: { statement: 'missing id' },
    })
  })

  it('round-trips hint-offered without hint text', () => {
    const sample = {
      event: 'hint-offered',
      data: {
        problemId: '11111111-1111-4111-8111-111111111111',
        id: '22222222-2222-4222-8222-222222222222',
      },
    } as const
    expectRoundTrip(ChatEvent, sample)
    expectRoundTrip(ChatHintOfferedPayload, sample.data)
    expectRejected(ChatHintOfferedPayload, {
      problemId: sample.data.problemId,
      id: sample.data.id,
      text: 'must not appear on the wire',
    })
    expectRejected(ChatEvent, {
      event: 'hint-offered',
      data: {
        problemId: sample.data.problemId,
        id: sample.data.id,
        text: 'must not appear on the wire',
      },
    })
    expectRejected(ChatEvent, {
      event: 'hint-offered',
      data: { id: sample.data.id },
    })
  })

  it('round-trips solution-seen with only problemId', () => {
    const sample = {
      event: 'solution-seen',
      data: { problemId: '11111111-1111-4111-8111-111111111111' },
    } as const
    expectRoundTrip(ChatEvent, sample)
    expectRoundTrip(ChatSolutionSeenPayload, sample.data)
    expectRejected(ChatSolutionSeenPayload, {
      problemId: sample.data.problemId,
      text: 'no solution text',
    })
    expectRejected(ChatEvent, {
      event: 'solution-seen',
      data: { problemId: sample.data.problemId, solution: 'leaked' },
    })
    expectRejected(ChatEvent, {
      event: 'solution-seen',
      data: {},
    })
  })

  it('round-trips an adaptation note with its reason, cited attempts and undo state', () => {
    const note = {
      id: '33333333-3333-4333-8333-333333333333',
      tag: 'log-replication',
      dial: 'hint_start',
      from: 'method',
      to: 'worked_step',
      reason: 'sticking-point',
      attemptIds: ['44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555'],
      undone: false,
    } as const
    expectRoundTrip(ChatEvent, { event: 'adaptation', data: note })
    expectRoundTrip(ChatAdaptationPayload, note)
    expectRoundTrip(AdaptationNote, { ...note, reason: 'correction', undone: true })
    expectRejected(AdaptationNote, { ...note, dial: 'depth' })
    expectRejected(AdaptationNote, { ...note, reason: 'mastered' })
    expectRejected(AdaptationNote, { ...note, misconception: 'must not appear on the wire' })
    expectRejected(ChatEvent, { event: 'adaptation', data: { ...note, attemptIds: undefined } })
  })

  it('round-trips a noted frame without the quoted learner text', () => {
    const sample = {
      event: 'noted',
      data: {
        id: '11111111-1111-4111-8111-111111111111',
        kind: 'override',
        scope: 'project',
        dial: 'hint_start',
        level: 'worked_step',
        tag: 'log-replication',
        undone: false,
      },
    } as const
    expectRoundTrip(ChatEvent, sample)
    expectRejected(ChatEvent, { event: 'noted', data: { ...sample.data, quote: 'from now on' } })
    expectRejected(ChatEvent, { event: 'noted', data: { ...sample.data, dial: 'tone' } })
  })

  it('round-trips confirmation-required for source-excerpts and reused-attempts', () => {
    const destination = {
      projectId: '550e8400-e29b-41d4-a716-446655440010',
      provider: 'openai',
      account: 'oauth',
      recipient: 'ChatGPT (siwc@example.com)',
      trainingNote: 'Uses your plan data controls.',
    }
    const sourceExcerpts = { ...destination, dataKind: 'source-excerpts' }
    expectRoundTrip(ChatEvent, { event: 'confirmation-required', data: sourceExcerpts })

    const reuse = { ...destination, dataKind: 'reused-attempts' }
    const reused = {
      ...reuse,
      originProjects: ['Stale reads lab', 'Quorum basics'],
    }
    expectRoundTrip(ChatEvent, { event: 'confirmation-required', data: reused })

    expectRejected(ChatEvent, { event: 'confirmation-required', data: reuse })
    expectRejected(ChatConfirmationRequiredPayload, {
      ...sourceExcerpts,
      originProjects: ['should not appear on source-excerpts'],
    })
    expectRejected(ChatConfirmationRequiredPayload, {
      ...reused,
      dataKind: 'unknown-kind',
    })
  })

  it('rejects an unknown event name', () => {
    expectRejected(ChatEvent, { event: 'cancel', data: { text: 'x' } })
  })

  it('rejects a known event name with the wrong payload shape', () => {
    expectRejected(ChatEvent, { event: 'delta', data: { message: 'not a delta' } })
    expectRejected(ChatEvent, { event: 'error', data: { text: 'not an error payload' } })
  })

  it('rejects a done frame with incomplete attribution', () => {
    expectRejected(ChatEvent, {
      event: 'done',
      data: { text: 'x', provider: 'anthropic', account: 'user@example.com' },
    })
    expectRejected(ChatEvent, {
      event: 'done',
      data: { text: 'x', provider: 'anthropic', model: 'claude-sonnet-4-5' },
    })
    expectRejected(ChatDonePayload, { text: 'x', provider: 'anthropic', account: 'a' })
  })

  it('rejects non-object payloads', () => {
    expectRejected(ChatEvent, { event: 'delta', data: 'Hello' })
    expectRejected(ChatEvent, null)
    expectRejected(ChatEvent, 'delta')
  })
})

describe('chat SSE payload schemas', () => {
  it('accept each payload without the frame envelope', () => {
    expectRoundTrip(ChatDeltaPayload, { text: 'chunk' })
    expectRoundTrip(ChatErrorPayload, { message: 'boom' })
    expectRoundTrip(ChatPracticePayload, {
      id: '11111111-1111-4111-8111-111111111111',
      statement: 'State the problem only',
    })
    expectRoundTrip(ChatHintOfferedPayload, {
      problemId: '11111111-1111-4111-8111-111111111111',
      id: '22222222-2222-4222-8222-222222222222',
    })
    expectRoundTrip(ChatSolutionSeenPayload, {
      problemId: '11111111-1111-4111-8111-111111111111',
    })
  })
})

describe('login SSE events', () => {
  it('round-trips a select frame', () => {
    const sample = {
      event: 'select',
      data: {
        message: 'Pick an account',
        options: [
          { id: 'work', label: 'Work' },
          { id: 'personal', label: 'Personal', description: 'Home account' },
        ],
      },
    } as const
    expectRoundTrip(LoginEvent, sample)
  })

  it('round-trips an auth_url frame', () => {
    expectRoundTrip(LoginEvent, {
      event: 'auth_url',
      data: { url: 'https://example.com/authorize', instructions: 'Open the URL in a browser' },
    })
    expectRoundTrip(LoginAuthUrlPayload, { url: 'https://example.com/authorize' })
  })

  it('round-trips a device_code frame', () => {
    const sample = {
      event: 'device_code',
      data: {
        userCode: 'ABCD-1234',
        verificationUri: 'https://example.com/device',
        intervalSeconds: 5,
        expiresInSeconds: 900,
      },
    } as const
    expectRoundTrip(LoginEvent, sample)
  })

  it('round-trips a progress frame', () => {
    expectRoundTrip(LoginEvent, {
      event: 'progress',
      data: { message: 'Waiting for approval' },
    })
  })

  it('round-trips a paste frame', () => {
    expectRoundTrip(LoginEvent, {
      event: 'paste',
      data: { message: 'Paste your API key', placeholder: 'sk-...' },
    })
    expectRoundTrip(LoginPastePayload, { message: 'Paste your API key' })
  })

  it('round-trips a done frame carrying an account', () => {
    const sample = {
      event: 'done',
      data: {
        account: {
          provider: 'anthropic',
          type: 'oauth',
          key: 'acct-1',
          email: 'user@example.com',
          orgName: 'Acme',
          groundingEligible: false,
        },
      },
    } as const
    expectRoundTrip(LoginEvent, sample)
  })

  it('round-trips an error frame', () => {
    expectRoundTrip(LoginEvent, { event: 'error', data: { message: 'login failed' } })
    expectRoundTrip(LoginErrorPayload, { message: 'login failed' })
  })

  it('rejects an unknown event name', () => {
    expectRejected(LoginEvent, { event: 'cancelled', data: { message: 'x' } })
    expectRejected(LoginEvent, { event: 'delta', data: { text: 'x' } })
  })

  it('rejects a done frame whose account fields are malformed', () => {
    expectRejected(LoginEvent, {
      event: 'done',
      data: { account: { provider: 'anthropic', type: 'oauth' } },
    })
    expectRejected(LoginEvent, {
      event: 'done',
      data: { account: { provider: 'anthropic', type: 'other', key: 'k' } },
    })
    expectRejected(LoginDonePayload, { account: { provider: 'anthropic' } })
    expectRejected(ProviderAccount, { provider: 'anthropic', type: 'oauth' })
  })

  it('rejects variant payloads missing required fields', () => {
    expectRejected(LoginEvent, {
      event: 'device_code',
      data: { userCode: 'ABCD-1234' },
    })
    expectRejected(LoginDeviceCodePayload, { verificationUri: 'https://example.com/device' })
    expectRejected(LoginSelectPayload, { message: 'Pick', options: [{ id: 'work' }] })
    expectRejected(LoginProgressPayload, {})
  })
})
