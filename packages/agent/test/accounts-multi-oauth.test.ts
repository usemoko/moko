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
    await expectAccounts(app, [ada, grace])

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

    await expectChatOnAccount(app, calls, {
      account: ada,
      authorization: 'Bearer sk-ant-oat-ada@example.com-rotated-access',
    })
  })
})
