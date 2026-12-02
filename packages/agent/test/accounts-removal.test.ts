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
    await deleteAndExpectAccounts(
      app,
      { provider: 'anthropic', account: String(grace.key), status: 204 },
      {
        remaining: [ada, openai],
        selection: { provider: 'anthropic', account: ada.key, model: CHAT_MODEL },
      },
    )

    await deleteAccount(app, {
      provider: 'anthropic',
      account: 'email:nobody@example.com|org:org-uuid-1',
      status: 404,
    })

    await expectChatOnAccount(app, calls, {
      account: ada,
      authorization: 'Bearer sk-ant-oat-ada@example.com-live-access',
    })
  })

  it('removing the active account re-selects sensibly, down to signed-out', async () => {
    const { app, identity } = await setupMockedApp('ada@example.com')
    const ada = await loginAnthropic(app, anthropicAccount('ada@example.com'))
    const grace = await loginAsSelected(app, identity, 'grace@example.com')
    await expectSelectedRemovalReselectsSameProvider(app, ada, grace)

    const openai = await expectProviderRemovalFallsBack(app, ada)

    await expectFinalRemovalSignsOut(app, openai)
  })
})
