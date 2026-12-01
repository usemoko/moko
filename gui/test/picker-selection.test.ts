import { describe, expect, it } from 'vite-plus/test'

import type { ProviderAccount, ProviderModels } from '../src/lib/agent-auth/state'
import {
  CHAT_LATEST,
  defaultModelId,
  modelsForAccount,
  selectionForProvider,
} from '../src/lib/picker/selection'

/**
 * Picker selection pure-helper seam (spec #21, tickets #26/#100): catalog
 * lookup is account-tagged only for Sign in with ChatGPT (openai + oauth).
 * Claude/Codex/Kimi OAuth must keep using provider-wide entries.
 */

const SIWC_MODELS = [
  { id: CHAT_LATEST, name: 'Chat latest' },
  { id: 'gpt-5.1', name: 'GPT-5.1' },
]

const CLAUDE_MODELS = [
  { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' },
  { id: 'claude-opus-4', name: 'Claude Opus 4' },
]

const CODEX_MODELS = [{ id: 'gpt-5-codex', name: 'GPT-5 Codex' }]

const KIMI_MODELS = [{ id: 'kimi-k2', name: 'Kimi K2' }]

const CATALOG: ProviderModels[] = [
  { provider: 'openai', account: 'siwc-1', models: SIWC_MODELS },
  { provider: 'openai', models: [{ id: 'gpt-4.1', name: 'GPT-4.1' }] },
  { provider: 'anthropic', models: CLAUDE_MODELS },
  { provider: 'openai-codex', models: CODEX_MODELS },
  { provider: 'kimi-coding', models: KIMI_MODELS },
]

const SIWC_ACCOUNT: ProviderAccount = {
  provider: 'openai',
  type: 'oauth',
  key: 'siwc-1',
  email: 'siwc@example.com',
}

const OPENAI_KEY_ACCOUNT: ProviderAccount = {
  provider: 'openai',
  type: 'api_key',
  key: 'sk-openai',
}

const CLAUDE_OAUTH: ProviderAccount = {
  provider: 'anthropic',
  type: 'oauth',
  key: 'claude-oauth-1',
  email: 'claude@example.com',
}

const CODEX_OAUTH: ProviderAccount = {
  provider: 'openai-codex',
  type: 'oauth',
  key: 'codex-oauth-1',
}

const KIMI_OAUTH: ProviderAccount = {
  provider: 'kimi-coding',
  type: 'oauth',
  key: 'kimi-oauth-1',
}

describe('modelsForAccount catalog lookup', () => {
  it('uses account-tagged rows only for openai oauth (SIWC)', () => {
    expect(modelsForAccount(CATALOG, 'openai', SIWC_ACCOUNT)).toEqual(SIWC_MODELS)
    // Missing SIWC row must not fall back to the provider-wide static list.
    expect(modelsForAccount(CATALOG, 'openai', { ...SIWC_ACCOUNT, key: 'siwc-missing' })).toEqual(
      [],
    )
  })

  it('uses provider-wide rows for Claude, Codex, and Kimi OAuth', () => {
    expect(modelsForAccount(CATALOG, 'anthropic', CLAUDE_OAUTH)).toEqual(CLAUDE_MODELS)
    expect(modelsForAccount(CATALOG, 'openai-codex', CODEX_OAUTH)).toEqual(CODEX_MODELS)
    expect(modelsForAccount(CATALOG, 'kimi-coding', KIMI_OAUTH)).toEqual(KIMI_MODELS)
  })

  it('uses provider-wide rows for openai API keys', () => {
    expect(modelsForAccount(CATALOG, 'openai', OPENAI_KEY_ACCOUNT)).toEqual([
      { id: 'gpt-4.1', name: 'GPT-4.1' },
    ])
  })
})

describe('defaultModelId SIWC vs other oauth', () => {
  it('skips chat-latest only for SIWC', () => {
    expect(defaultModelId(SIWC_MODELS, 'openai', 'oauth')).toBe('gpt-5.1')
    expect(defaultModelId([{ id: CHAT_LATEST, name: 'Chat latest' }], 'openai', 'oauth')).toBe(
      undefined,
    )
    expect(defaultModelId(CLAUDE_MODELS, 'anthropic', 'oauth')).toBe('claude-sonnet-4-5')
  })
})

describe('selectionForProvider non-SIWC oauth', () => {
  it('defaults Claude OAuth from the provider-wide catalog', () => {
    const next = selectionForProvider(
      {
        status: 'ready',
        accounts: [CLAUDE_OAUTH],
        reLogin: [],
        models: CATALOG,
      },
      'anthropic',
    )
    expect(next).toEqual({
      provider: 'anthropic',
      account: CLAUDE_OAUTH.key,
      model: 'claude-sonnet-4-5',
    })
  })
})
