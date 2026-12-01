/**
 * Grounding wire schemas (#97): ChatRequest flag, done labels, SSE frames.
 */

import {
  ChatConfirmationRequiredPayload,
  ChatDonePayload,
  ChatEvent,
  ChatGroundingUnavailablePayload,
  ChatRequest,
  GroundingConfirmationBody,
  ProviderAccount,
} from '@moko/agent-contract'
import { type } from 'arktype'
import type { Type } from 'arktype'
import { describe, expect, it } from 'vite-plus/test'

const PROJECT_ID = '550e8400-e29b-41d4-a716-446655440010'
const CHAT_ID = '550e8400-e29b-41d4-a716-446655440000'

function expectAccepted(arkSchema: Type, sample: unknown): void {
  const parsed = arkSchema(sample)
  expect(parsed).not.toBeInstanceOf(type.errors)
  expect(parsed).toEqual(sample)
}

function expectRejected(arkSchema: Type, sample: unknown): void {
  expect(arkSchema(sample)).toBeInstanceOf(type.errors)
}

function caseChatRequestFlags(): void {
  expectAccepted(ChatRequest, {
    chatId: CHAT_ID,
    text: 'Explain quorum',
    grounding: 'general-help',
  })
  expectAccepted(ChatRequest, { chatId: CHAT_ID, text: 'Explain quorum' })
  expectRejected(ChatRequest, {
    chatId: CHAT_ID,
    text: 'Explain quorum',
    grounding: 'grounded',
  })
}

function caseDoneLabels(): void {
  expectAccepted(ChatDonePayload, {
    text: 'Because the paper says so.',
    provider: 'openai',
    account: 'oauth',
    model: 'gpt-5',
    grounding: {
      kind: 'grounded',
      sources: [{ sourceId: 's1', name: 'Paper', page: 2 }],
    },
  })
  expectAccepted(ChatDonePayload, {
    text: 'General overview.',
    provider: 'anthropic',
    account: 'email:x',
    model: 'claude',
    grounding: { kind: 'general-help', sources: [] },
  })
  expectRejected(ChatDonePayload, {
    text: 'x',
    provider: 'openai',
    account: 'oauth',
    model: 'm',
    grounding: {
      kind: 'general-help',
      sources: [{ sourceId: 's', name: 'N' }],
    },
  })
}

function caseConfirmationFrames(): void {
  const confirmation = {
    event: 'confirmation-required' as const,
    data: {
      projectId: PROJECT_ID,
      provider: 'openai',
      account: 'oauth',
      dataKind: 'source-excerpts' as const,
      recipient: 'ChatGPT (siwc@example.com)',
      trainingNote: 'Uses your plan data controls.',
    },
  }
  expectAccepted(ChatEvent, confirmation)
  expectAccepted(ChatConfirmationRequiredPayload, confirmation.data)

  const eligible = {
    provider: 'openai',
    type: 'oauth' as const,
    key: 'oauth',
    groundingEligible: true,
  }
  expectAccepted(ProviderAccount, eligible)
  expectAccepted(ChatEvent, {
    event: 'grounding-unavailable',
    data: {
      projectId: PROJECT_ID,
      provider: 'anthropic',
      account: 'email:x',
      eligibleAccounts: [eligible],
    },
  })
  expectAccepted(ChatGroundingUnavailablePayload, {
    projectId: PROJECT_ID,
    provider: 'anthropic',
    account: 'email:x',
    eligibleAccounts: [eligible],
  })
  expectAccepted(GroundingConfirmationBody, { provider: 'openai', account: 'oauth' })
  expectRejected(GroundingConfirmationBody, { provider: '', account: 'oauth' })
}

describe('grounding wire schemas (#97)', () => {
  it('accepts general-help chat requests and rejects unknown grounding flags', () => {
    caseChatRequestFlags()
  })

  it('round-trips done grounding labels and confirmation frames', () => {
    caseDoneLabels()
    caseConfirmationFrames()
  })
})
