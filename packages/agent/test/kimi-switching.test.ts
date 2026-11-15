/**
 * Switching between the Claude and Kimi providers (spec #21, ticket #28):
 * consecutive turns attribute to the active selection, the history carries
 * turn one's attribution, and the Kimi turn carries the fingerprint +
 * bearer headers.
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

    // Turn one on the Claude selection.
    await expectClaudeTurn(app, anthropic, calls)

    // Turn two on the Kimi selection, history carrying turn one's attribution.
    await expectKimiTurnAfterSwitch(app, anthropic, calls)
  })
})
