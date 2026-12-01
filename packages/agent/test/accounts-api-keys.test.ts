/**
 * API-key provider seam tests (spec #21, ticket #29) — see
 * accounts-harness.ts for the shared temp-store setup.
 */

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import { cleanupAccountsTempStore, keyFingerprint, loginApiKey } from './accounts/harness'
import {
  expectCatalogHasModel,
  expectLoginRejected,
  expectProviderAuthTypes,
  expectSecretAbsent,
  isolatedAppSetup,
} from './accounts/scenarios'
import { expectAccounts } from './helpers'

afterEach(cleanupAccountsTempStore)

describe('API-key providers', () => {
  it('adds an API-key account through the paste flow without exposing the key', async () => {
    const app = await isolatedAppSetup()

    const account = await loginApiKey(app, 'openai', 'sk-test-openai-key')

    // The picker catalog now includes the provider's models.
    await expectCatalogHasModel(app, 'openai', 'gpt-4.1')

    // The raw key never appears on any status surface.
    await expectSecretAbsent(app, 'sk-test-openai-key')
    expect(account).toEqual({
      provider: 'openai',
      type: 'api_key',
      key: keyFingerprint('sk-test-openai-key'),
      groundingEligible: false,
    })
  })

  it('persists across restarts and keeps the catalog unlocked', async () => {
    const app = await isolatedAppSetup()
    const account = await loginApiKey(app, 'openai', 'sk-test-openai-key')

    // Simulate a sidecar restart: a brand-new app over the same credential
    // store file still lists the account, resolves the single-account
    // default selection (#26), and serves the unlocked catalog.
    const restarted = createAgentServer()
    await expectAccounts(restarted, [account], {
      provider: 'openai',
      account: String(account.key),
      model: 'chat-latest',
    })
    await expectCatalogHasModel(restarted, 'openai', 'chat-latest')
  })

  it('same key replaces in place; a different key adds a distinct account', async () => {
    const app = await isolatedAppSetup()

    const first = await loginApiKey(app, 'groq', 'sk-groq-first')
    const second = await loginApiKey(app, 'groq', 'sk-groq-second')
    await expectAccounts(app, [first, second])

    const again = await loginApiKey(app, 'groq', 'sk-groq-first')
    expect(again).toEqual(first)
    await expectAccounts(app, [first, second])
  })
})

describe('API-key provider catalog', () => {
  it('lists addable providers with their supported auth types', async () => {
    const app = await isolatedAppSetup()

    await expectProviderAuthTypes(app, {
      anthropic: ['oauth', 'api_key'],
      groq: ['api_key'],
    })

    await expectLoginRejected(app, { provider: 'nope', type: 'oauth' }, 404)
    await expectLoginRejected(app, { provider: 'groq', type: 'oauth' }, 400)
  })
})
