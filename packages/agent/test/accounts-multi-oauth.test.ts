/**
 * Multi-account OAuth login seam tests (spec #21, ticket #29) — see
 * accounts-harness.ts for the shared mocked-Anthropic setup.
 */

import { afterEach, describe, it } from 'vite-plus/test'

import {
  CHAT_MODEL,
  cleanupAccountsTempStore,
  anthropicAccount,
  loginAnthropic,
} from './accounts/harness'
import {
  expectChatOnAccount,
  loginAs,
  rotateAndRelogin,
  selectAccount,
  setupMockedApp,
} from './accounts/scenarios'
import { expectAccounts } from './helpers'

afterEach(cleanupAccountsTempStore)

describe('multi-account OAuth login', () => {
  it('adds a distinct account per identity; re-login replaces the same identity in place', async () => {
    const { app, calls, identity } = await setupMockedApp('ada@example.com')

    const ada = await loginAnthropic(app, anthropicAccount('ada@example.com'))
    await expectAccounts(app, [ada], {
      provider: 'anthropic',
      account: ada.key,
      model: CHAT_MODEL,
    })

    const grace = await loginAs(app, identity, 'grace@example.com')
    // Two accounts: the single-account default no longer resolves.
    await expectAccounts(app, [ada, grace])

    // Any stored account can become the active selection.
    await selectAccount(app, ada)

    // Re-authenticating the same identity replaces its credential in place:
    // still two accounts, and the persisted selection (keyed to the stored
    // row) keeps resolving onto the rotated credential.
    await rotateAndRelogin(app, identity, { email: 'ada@example.com', expected: ada })
    await expectAccounts(app, [ada, grace], {
      provider: 'anthropic',
      account: ada.key,
      model: CHAT_MODEL,
    })

    // The next turn runs on the replaced credential: the provider sees the
    // rotated access token, proving the stored row was updated rather than
    // orphaned.
    await expectChatOnAccount(app, calls, {
      account: ada,
      authorization: 'Bearer sk-ant-oat-ada@example.com-rotated-access',
    })
  })
})
