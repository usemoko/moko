import { describe, it } from 'vite-plus/test'

import {
  ActiveModelSelection,
  AuthModelsResponse,
  AuthProvidersResponse,
  AuthStatusResponse,
  ChatMessage,
  ChatRequest,
  DeleteAccountBody,
  ErrorResponse,
  HealthResponse,
  LoginBody,
  LogoutBody,
  PasteBody,
  ProviderAccount,
  ProviderDescriptor,
  ReLoginAccount,
  SelectBody,
  SelectionBody,
} from '../src/index'
import { expectRejected, expectRoundTrip } from './roundtrip'

/**
 * Plain request/response seam: every body and JSON response the sidecar
 * accepts or emits is round-tripped against a literal known wire sample,
 * and the malformed variants called out by #31 are rejected.
 */

describe('chat request', () => {
  it('round-trips a bare user message', () => {
    expectRoundTrip(ChatRequest, { messages: [{ role: 'user', content: 'Hi' }] })
  })

  it('round-trips a message with complete attribution', () => {
    expectRoundTrip(ChatRequest, {
      messages: [
        { role: 'user', content: 'Hi' },
        {
          role: 'assistant',
          content: 'Hello!',
          provider: 'anthropic',
          model: 'claude-sonnet-4-5',
        },
      ],
    })
  })

  it('rejects an empty message list', () => {
    expectRejected(ChatRequest, { messages: [] })
  })

  it('rejects incomplete message attribution', () => {
    expectRejected(ChatRequest, {
      messages: [{ role: 'assistant', content: 'x', provider: 'anthropic' }],
    })
    expectRejected(ChatRequest, {
      messages: [{ role: 'assistant', content: 'x', model: 'claude-sonnet-4-5' }],
    })
    expectRejected(ChatMessage, { role: 'assistant', content: 'x', provider: 'anthropic' })
  })

  it('rejects unknown roles and missing content', () => {
    expectRejected(ChatRequest, { messages: [{ role: 'system', content: 'x' }] })
    expectRejected(ChatRequest, { messages: [{ role: 'user' }] })
    expectRejected(ChatRequest, {})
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

  it('round-trips a models response', () => {
    expectRoundTrip(AuthModelsResponse, {
      providers: [
        { provider: 'anthropic', models: [{ id: 'claude-sonnet-4-5', name: 'Sonnet 4.5' }] },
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
