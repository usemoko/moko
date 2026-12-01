/**
 * Sidecar HTTP tests for unfinished-practice continuity (#89). Real learning
 * store, stubbed provider fetch, `app.request`. Every post-open outbound body
 * carries the gated excerpt (statement, draft, accepted help) and not the
 * prepared solution. A failure does not switch accounts.
 */

import { describe, it } from 'vite-plus/test'

import { keepsStateThroughFailureThenContinues } from './practice-continuity/failure'
import { installContinuityCleanup } from './practice-continuity/fixtures'
import {
  continuesAfterAccountSwitch,
  continuesAfterCrossProviderSwitch,
  continuesAfterModelSwitch,
} from './practice-continuity/switches'

installContinuityCleanup()

describe('practice continuity across selection changes (#89)', () => {
  it('continues the unfinished problem after a same-provider model switch', async () => {
    await continuesAfterModelSwitch()
  })

  it('continues the unfinished problem after a same-provider account switch', async () => {
    await continuesAfterAccountSwitch()
  })

  it('continues the unfinished problem after an explicit cross-provider switch', async () => {
    await continuesAfterCrossProviderSwitch()
  })

  it('keeps draft, problem, and help when the selected account fails, then continues on retry or explicit reselection', async () => {
    await keepsStateThroughFailureThenContinues()
  })
})
