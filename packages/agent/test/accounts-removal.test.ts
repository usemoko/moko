/**
 * Per-account removal seam tests (spec #21, ticket #29) — see
 * accounts-harness.ts for the shared mocked-Anthropic setup.
 */

import { afterEach, describe, it } from 'vite-plus/test'

import {
  CHAT_MODEL,
  cleanupAccountsTempStore,
  anthropicAccount,
  loginAnthropic,
  loginApiKey,
} from './accounts/harness'
import {
  deleteAccount,
  deleteAndExpectAccounts,
  expectChatOnAccount,
  expectFinalRemovalSignsOut,
  expectProviderRemovalFallsBack,
  expectSelectedRemovalReselectsSameProvider,
  loginAsSelected,
  setupMockedApp,
} from './accounts/scenarios'

afterEach(cleanupAccountsTempStore)

describe('per-account removal', () => {
  it('removing one account leaves siblings functional', async () => {
    const { app, calls, identity } = await setupMockedApp('ada@example.com')
    const ada = await loginAnthropic(app, anthropicAccount('ada@example.com'))
    const grace = await loginAsSelected(app, identity, 'grace@example.com')
    const openai = await loginApiKey(app, 'openai', 'sk-test-openai-key')
    // Removing grace leaves ada (same provider) and the OpenAI API-key
    // account (sibling provider) fully listed.
    await deleteAndExpectAccounts(
      app,
      { provider: 'anthropic', account: String(grace.key), status: 204 },
      {
        remaining: [ada, openai],
        selection: { provider: 'anthropic', account: ada.key, model: CHAT_MODEL },
      },
    )

    // Unknown accounts are a 404, not a crash.
    await deleteAccount(app, {
      provider: 'anthropic',
      account: 'email:nobody@example.com|org:org-uuid-1',
      status: 404,
    })

    // The remaining OAuth account still drives chat.
    await expectChatOnAccount(app, calls, {
      account: ada,
      authorization: 'Bearer sk-ant-oat-ada@example.com-live-access',
    })
  })

  it('removing the active account re-selects sensibly, down to signed-out', async () => {
    const { app, identity } = await setupMockedApp('ada@example.com')
    const ada = await loginAnthropic(app, anthropicAccount('ada@example.com'))
    const grace = await loginAsSelected(app, identity, 'grace@example.com')
    // Deleting the selected account re-homes the selection to a remaining
    // account of the same provider, so chat keeps working.
    await expectSelectedRemovalReselectsSameProvider(app, ada, grace)

    // Deleting the last account of the provider falls back across providers
    // when one remains.
    const openai = await expectProviderRemovalFallsBack(app, ada)

    // Deleting every account clears the selection: the chat route reports
    // signed-out (401) instead of stranding on a dead selection.
    await expectFinalRemovalSignsOut(app, openai)
  })
})
