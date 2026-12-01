/**
 * Switching between the Claude and Kimi providers (spec #21, ticket #28):
 * consecutive same-chat turns attribute to the active selection, server-owned
 * history carries turn one's attribution into the Kimi request, and the Kimi
 * turn carries the fingerprint + bearer headers.
 */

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

    // Turn one on the Claude selection; keep chatId for the same-chat follow-up.
    const chatId = await expectClaudeTurn(app, anthropic, calls)

    // Turn two on Kimi in the same chat: history carries turn one's attribution.
    await expectKimiTurnAfterSwitch(app, anthropic, calls, chatId)
  })
})
