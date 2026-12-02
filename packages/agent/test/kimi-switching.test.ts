import { describe, it } from 'vite-plus/test'

import {
  expectClaudeTurn,
  expectKimiTurnAfterSwitch,
  mockSwitchingEndpoints,
  switchingStore,
} from './kimi-chat/scenarios'
import { appOver, freshKimiTempStore, useKimiTempStore } from './kimi/harness'

describe('switching between kimi and other providers', () => {
  useKimiTempStore()

  it('attributes consecutive claude and kimi turns to their selections', async () => {
    await freshKimiTempStore('moko-kimi-switch-')
    const { anthropic, calls } = mockSwitchingEndpoints()
    const app = appOver(switchingStore())

    const chatId = await expectClaudeTurn(app, anthropic, calls)

    await expectKimiTurnAfterSwitch(app, anthropic, calls, chatId)
  })
})
