import { describe, it } from 'vite-plus/test'

import {
  ActiveModelSelection,
  AuthModelsResponse,
  AuthProvidersResponse,
  AuthStatusResponse,
  ChatDetail,
  ChatIdParams,
  ChatListResponse,
  ChatMessage,
  ChatRequest,
  ChatSummary,
  DeleteAccountBody,
  ErrorResponse,
  HealthResponse,
  LoginBody,
  LogoutBody,
  PasteBody,
  PracticeAction,
  PracticeProblem,
  PracticeResponse,
  ProviderAccount,
  ProviderDescriptor,
  ProviderModels,
  ReLoginAccount,
  SelectBody,
  SelectionBody,
} from '../src/index'
import {
  ProjectSourceCreateBody,
  ProjectSourceDetail,
  ProjectSourceListResponse,
  ProjectSourceMetadata,
  ProjectSourcePatchBody,
} from '../src/project-sources'
import { expectRejected, expectRoundTrip } from './roundtrip'

/**
 * Plain request/response seam: every body and JSON response the sidecar
 * accepts or emits is round-tripped against a literal known wire sample,
 * and the malformed variants called out by the contract are rejected.
 */

const CHAT_ID = '550e8400-e29b-41d4-a716-446655440000'
const CREATED_AT = 1_700_000_000_000

describe('chat request', () => {
  it('round-trips a chatId plus non-blank text', () => {
    expectRoundTrip(ChatRequest, { chatId: CHAT_ID, text: 'Hi' })
  })

  it('keeps explicit practice and feedback actions separate from learner text', () => {
    expectRoundTrip(ChatRequest, { chatId: CHAT_ID, action: 'practice' })
    expectRoundTrip(ChatRequest, {
      chatId: CHAT_ID,
      action: 'feedback',
      problemId: '550e8400-e29b-41d4-a716-446655440001',
    })
    expectRejected(ChatRequest, { chatId: CHAT_ID, action: 'practice', text: 'Explain first' })
    expectRejected(ChatRequest, { chatId: CHAT_ID, action: 'feedback' })
  })

  it('rejects blank text and non-uuid chat ids', () => {
    expectRejected(ChatRequest, { chatId: CHAT_ID, text: '   ' })
    expectRejected(ChatRequest, { chatId: CHAT_ID, text: '' })
    expectRejected(ChatRequest, { chatId: 'not-a-uuid', text: 'Hi' })
    expectRejected(ChatRequest, { chatId: CHAT_ID })
    expectRejected(ChatRequest, { text: 'Hi' })
  })

  it('rejects legacy caller-owned message history', () => {
    expectRejected(ChatRequest, {
      messages: [{ role: 'user', content: 'Hi' }],
    })
    expectRejected(ChatRequest, {
      chatId: CHAT_ID,
      text: 'Hi',
      messages: [{ role: 'user', text: 'Hi', createdAt: CREATED_AT }],
    })
    // Extra keys are allowed by arktype defaults; a body that is only the
    // old envelope (no chatId/text) must still fail.
    expectRejected(ChatRequest, {
      messages: [
        {
          role: 'assistant',
          content: 'Hello!',
          provider: 'anthropic',
          model: 'claude-sonnet-4-5',
        },
      ],
    })
  })
})

describe('chat message and resource shapes', () => {
  it('round-trips a user message', () => {
    expectRoundTrip(ChatMessage, {
      role: 'user',
      text: 'Hi',
      createdAt: CREATED_AT,
    })
  })

  it('round-trips an assistant message with full attribution', () => {
    expectRoundTrip(ChatMessage, {
      role: 'assistant',
      text: 'Hello!',
      createdAt: CREATED_AT,
      provider: 'anthropic',
      account: 'acct-1',
      model: 'claude-sonnet-4-5',
    })
  })

  it('rejects assistant messages missing attribution fields', () => {
    expectRejected(ChatMessage, {
      role: 'assistant',
      text: 'x',
      createdAt: CREATED_AT,
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
    })
    expectRejected(ChatMessage, {
      role: 'assistant',
      text: 'x',
      createdAt: CREATED_AT,
    })
    expectRejected(ChatMessage, {
      role: 'user',
      content: 'legacy content key',
      createdAt: CREATED_AT,
    })
  })

  it('round-trips chat id params, summary, list, and detail', () => {
    expectRoundTrip(ChatIdParams, { chatId: CHAT_ID })
    expectRejected(ChatIdParams, { chatId: 'abc' })

    const summary = {
      id: CHAT_ID,
      title: 'New chat',
      createdAt: CREATED_AT,
    }
    expectRoundTrip(ChatSummary, summary)
    expectRoundTrip(ChatListResponse, { chats: [summary] })
    expectRoundTrip(ChatDetail, {
      chat: summary,
      messages: [
        { role: 'user', text: 'Hi', createdAt: CREATED_AT },
        {
          role: 'assistant',
          text: 'Hello!',
          createdAt: CREATED_AT + 1,
          provider: 'anthropic',
          account: 'acct-1',
          model: 'claude-sonnet-4-5',
        },
      ],
    })
  })

  it('rejects chat summaries with non-uuid ids or non-integer timestamps', () => {
    expectRejected(ChatSummary, { id: 'x', title: 't', createdAt: CREATED_AT })
    expectRejected(ChatSummary, {
      id: CHAT_ID,
      title: 't',
      createdAt: 1.5,
    })
  })
})

const PROBLEM_ID = '550e8400-e29b-41d4-a716-446655440001'
const HINT_ID = '550e8400-e29b-41d4-a716-446655440002'
const SOURCE_ID = '550e8400-e29b-41d4-a716-446655440003'
const PROJECT_ID = '550e8400-e29b-41d4-a716-446655440004'

describe('practice help actions and problem shapes (#88)', () => {
  it('round-trips new Focus actions for draft, hints, solution-seen, and skip', () => {
    expectRoundTrip(PracticeAction, { action: 'save-draft', draft: 'partial work' })
    expectRoundTrip(PracticeAction, { action: 'accept-hint', hintId: HINT_ID })
    expectRoundTrip(PracticeAction, { action: 'decline-hint', hintId: HINT_ID })
    expectRoundTrip(PracticeAction, { action: 'solution-seen' })
    expectRoundTrip(PracticeAction, { action: 'skip' })
    expectRoundTrip(PracticeAction, { action: 'leave', draft: 'left draft' })
    expectRoundTrip(PracticeAction, { action: 'resume' })
    expectRoundTrip(PracticeAction, { action: 'reveal' })
    expectRoundTrip(PracticeAction, { action: 'submit', response: 'my answer' })
  })

  it('rejects malformed practice actions', () => {
    expectRejected(PracticeAction, { action: 'save-draft' })
    expectRejected(PracticeAction, { action: 'accept-hint' })
    expectRejected(PracticeAction, { action: 'accept-hint', hintId: 'not-a-uuid' })
    expectRejected(PracticeAction, { action: 'skip', draft: 'extra' })
    expectRejected(PracticeAction, { action: 'submit', response: '   ' })
  })

  it('round-trips optional help and pending hintOffer without offer text', () => {
    expectRoundTrip(PracticeProblem, {
      id: PROBLEM_ID,
      chatId: CHAT_ID,
      statement: 'What is 2+2?',
      draft: '',
      status: 'active',
      hintOffer: { id: HINT_ID },
      help: [
        { kind: 'clarification', text: 'Integers only.', createdAt: CREATED_AT },
        { kind: 'hint', text: 'Try grouping.', createdAt: CREATED_AT + 1 },
      ],
    })
    expectRejected(PracticeProblem, {
      id: PROBLEM_ID,
      chatId: CHAT_ID,
      statement: 'What is 2+2?',
      draft: '',
      status: 'active',
      hintOffer: { id: HINT_ID, text: 'must not leak' },
    })
  })

  it('round-trips skipped without solution and assisted attempts', () => {
    expectRoundTrip(PracticeProblem, {
      id: PROBLEM_ID,
      chatId: CHAT_ID,
      statement: 'What is 2+2?',
      draft: 'left alone',
      status: 'skipped',
    })
    expectRejected(PracticeProblem, {
      id: PROBLEM_ID,
      chatId: CHAT_ID,
      statement: 'What is 2+2?',
      draft: '',
      status: 'skipped',
      solution: 'hidden',
    })
    expectRoundTrip(PracticeProblem, {
      id: PROBLEM_ID,
      chatId: CHAT_ID,
      statement: 'What is 2+2?',
      draft: '',
      status: 'submitted',
      solution: '4',
      attempt: {
        id: HINT_ID,
        response: '4 with a hint',
        classification: 'assisted',
      },
    })
    expectRoundTrip(PracticeProblem, {
      id: PROBLEM_ID,
      chatId: CHAT_ID,
      statement: 'What is 2+2?',
      draft: '',
      status: 'submitted',
      solution: '4',
      attempt: {
        id: HINT_ID,
        response: '4 alone',
        classification: 'independent',
      },
    })
    expectRoundTrip(PracticeResponse, { problem: null })
  })
})

describe('project sources wire shapes (#94)', () => {
  it('round-trips list, detail, create, and patch bodies', () => {
    const summary = { id: SOURCE_ID, name: 'Notes', kind: 'text' } as const
    expectRoundTrip(ProjectSourceMetadata, summary)
    expectRoundTrip(ProjectSourceListResponse, { sources: [summary] })

    const detail = {
      source: {
        id: SOURCE_ID,
        name: 'Notes',
        kind: 'text',
        passages: [{ text: 'First.\n\n' }, { text: 'Second.' }],
      },
    } as const
    expectRoundTrip(ProjectSourceDetail, detail)

    expectRoundTrip(ProjectSourceCreateBody, {
      kind: 'text',
      name: 'Notes',
      text: 'First.\n\nSecond.',
    })
    expectRoundTrip(ProjectSourceCreateBody, {
      kind: 'file',
      name: 'notes.md',
      text: '# Title',
    })

    expectRoundTrip(ProjectSourcePatchBody, { name: 'Renamed' })
    expectRoundTrip(ProjectSourcePatchBody, {
      kind: 'file',
      name: 'replacement.txt',
      text: 'Replaced body',
    })
  })

  it('rejects blank names, empty text, and extra detail keys', () => {
    expectRejected(ProjectSourceCreateBody, { kind: 'text', name: '   ', text: 'x' })
    expectRejected(ProjectSourceCreateBody, { kind: 'text', name: 'Notes', text: '   ' })
    expectRejected(ProjectSourcePatchBody, { name: '   ' })
    expectRejected(ProjectSourceDetail, {
      source: {
        id: SOURCE_ID,
        name: 'Notes',
        kind: 'text',
        passages: [{ text: 'x' }],
        path: '/etc/passwd',
      },
    })
    expectRejected(ProjectSourceListResponse, {
      sources: [{ id: SOURCE_ID, name: 'Notes', kind: 'pdf' }],
    })
    expectRejected(ProjectSourceCreateBody, {
      kind: 'file',
      name: `../${PROJECT_ID}.txt`,
      text: 'x',
    })
  })
})

describe('auth request bodies', () => {
  it('round-trips an explicit login body', () => {
    expectRoundTrip(LoginBody, { provider: 'anthropic', type: 'oauth' })
    expectRoundTrip(LoginBody, { provider: 'kimi' })
  })

  it('rejects a present-but-empty login body', () => {
    expectRejected(LoginBody, {})
    expectRejected(LoginBody, { type: 'oauth' })
    expectRejected(LoginBody, { provider: '' })
    expectRejected(LoginBody, { provider: 'anthropic', type: 'other' })
  })

  it('round-trips a logout body naming one provider', () => {
    expectRoundTrip(LogoutBody, { provider: 'anthropic' })
  })

  it('rejects a blank logout provider', () => {
    expectRejected(LogoutBody, { provider: '' })
    expectRejected(LogoutBody, { provider: 42 })
  })

  it('round-trips a paste answer', () => {
    expectRoundTrip(PasteBody, { input: 'sk-ant-api03-...' })
  })

  it('rejects a blank or missing paste input', () => {
    expectRejected(PasteBody, { input: '   ' })
    expectRejected(PasteBody, {})
    expectRejected(PasteBody, { input: 7 })
  })

  it('round-trips a select answer', () => {
    expectRoundTrip(SelectBody, { option: 'work' })
  })

  it('rejects a blank select option', () => {
    expectRejected(SelectBody, { option: '' })
    expectRejected(SelectBody, { option: '  ' })
  })

  it('round-trips account deletion', () => {
    expectRoundTrip(DeleteAccountBody, { provider: 'anthropic', account: 'acct-1' })
  })

  it('rejects incomplete deletion bodies', () => {
    expectRejected(DeleteAccountBody, { provider: 'anthropic' })
    expectRejected(DeleteAccountBody, { account: 'acct-1' })
    expectRejected(DeleteAccountBody, { provider: 'anthropic', account: '' })
  })

  it('round-trips a model selection', () => {
    expectRoundTrip(SelectionBody, {
      provider: 'anthropic',
      account: 'acct-1',
      model: 'claude-sonnet-4-5',
    })
  })

  it('rejects incomplete selection bodies', () => {
    expectRejected(SelectionBody, { provider: 'anthropic', account: 'acct-1' })
    expectRejected(SelectionBody, { provider: 'anthropic', account: 'a', model: '' })
  })
})

describe('shared account and provider shapes', () => {
  it('round-trips an oauth account with all optional fields', () => {
    expectRoundTrip(ProviderAccount, {
      provider: 'anthropic',
      type: 'oauth',
      key: 'acct-1',
      email: 'user@example.com',
      orgName: 'Acme',
    })
  })

  it('round-trips an api_key account without optional fields', () => {
    expectRoundTrip(ProviderAccount, { provider: 'kimi', type: 'api_key', key: 'sk-...' })
  })

  it('rejects an unknown credential type', () => {
    expectRejected(ProviderAccount, { provider: 'kimi', type: 'token', key: 'k' })
  })

  it('round-trips a re-login account', () => {
    expectRoundTrip(ReLoginAccount, {
      provider: 'anthropic',
      email: 'user@example.com',
      orgName: 'Acme',
      cause: 'token_expired',
    })
    expectRoundTrip(ReLoginAccount, { provider: 'kimi', cause: 'missing' })
  })

  it('round-trips a provider descriptor', () => {
    expectRoundTrip(ProviderDescriptor, {
      id: 'anthropic',
      name: 'Anthropic',
      authTypes: ['oauth', 'api_key'],
    })
  })

  it('rejects descriptors with unknown auth types', () => {
    expectRejected(ProviderDescriptor, { id: 'anthropic', name: 'Anthropic', authTypes: ['other'] })
  })

  it('round-trips an active model selection', () => {
    expectRoundTrip(ActiveModelSelection, {
      provider: 'anthropic',
      account: 'acct-1',
      model: 'claude-sonnet-4-5',
    })
  })

  it('round-trips provider-wide and account-scoped picker envelopes', () => {
    expectRoundTrip(ProviderModels, {
      provider: 'anthropic',
      models: [{ id: 'claude-sonnet-4-5', name: 'Sonnet 4.5' }],
    })
    expectRoundTrip(ProviderModels, {
      provider: 'openai',
      account: 'email:user@example.com',
      models: [{ id: 'gpt-5', name: 'GPT-5' }],
    })
  })
})

describe('JSON responses', () => {
  it('round-trips health and error responses', () => {
    expectRoundTrip(HealthResponse, { ok: true })
    expectRejected(HealthResponse, { ok: false })
    expectRoundTrip(ErrorResponse, { error: 'provider not found' })
    expectRejected(ErrorResponse, {})
  })

  it('round-trips a status response with every account kind and no selection', () => {
    expectRoundTrip(AuthStatusResponse, {
      accounts: [
        { provider: 'anthropic', type: 'oauth', key: 'acct-1', email: 'user@example.com' },
        { provider: 'kimi', type: 'api_key', key: 'sk-...' },
      ],
      reLogin: [{ provider: 'anthropic', email: 'user@example.com', cause: 'token_expired' }],
      selection: null,
    })
  })

  it('round-trips a status response with an active selection', () => {
    expectRoundTrip(AuthStatusResponse, {
      accounts: [],
      reLogin: [],
      selection: { provider: 'anthropic', account: 'acct-1', model: 'claude-sonnet-4-5' },
    })
  })

  it('rejects status responses with malformed accounts', () => {
    expectRejected(AuthStatusResponse, {
      accounts: [{ provider: 'anthropic', type: 'oauth' }],
      reLogin: [],
      selection: null,
    })
    expectRejected(AuthStatusResponse, { accounts: [], reLogin: [] })
  })

  it('round-trips a providers response', () => {
    expectRoundTrip(AuthProvidersResponse, {
      providers: [
        { id: 'anthropic', name: 'Anthropic', authTypes: ['oauth', 'api_key'] },
        { id: 'kimi', name: 'Kimi', authTypes: ['api_key'] },
      ],
    })
  })

  it('round-trips a models response including account-scoped entries', () => {
    expectRoundTrip(AuthModelsResponse, {
      providers: [
        { provider: 'anthropic', models: [{ id: 'claude-sonnet-4-5', name: 'Sonnet 4.5' }] },
        {
          provider: 'openai',
          account: 'email:user@example.com',
          models: [{ id: 'gpt-5', name: 'GPT-5' }],
        },
        { provider: 'kimi', models: [{ id: 'k2', name: 'K2' }] },
      ],
    })
  })

  it('rejects model entries missing a name', () => {
    expectRejected(AuthModelsResponse, {
      providers: [{ provider: 'anthropic', models: [{ id: 'm' }] }],
    })
  })
})
