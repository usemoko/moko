/**
 * The auth-filtered picker catalog for the Kimi provider (spec #21,
 * ticket #28): no catalog entry without a connected account, the kimi chat
 * models once connected, and the entry gone again after sign-out.
 */

import { describe, it } from 'vite-plus/test'

import { freshKimiTempStore, useKimiTempStore } from './kimi-harness'
import { mockKimiEndpoints } from './kimi-helpers'
import { expectCatalogCleared, expectCatalogEmpty, expectCatalogWithKimi } from './kimi-scenarios'

describe('kimi picker catalog', () => {
  useKimiTempStore()

  it('lists kimi models only while a kimi account is connected', async () => {
    await freshKimiTempStore('moko-kimi-catalog-')
    mockKimiEndpoints()

    // No account → no kimi catalog entry.
    await expectCatalogEmpty()

    // Connected → the kimi chat models appear.
    const seeded = await expectCatalogWithKimi()

    // Signed out → the catalog entry disappears again.
    await expectCatalogCleared(seeded)
  })
})
