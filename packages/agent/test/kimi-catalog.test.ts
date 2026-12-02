import { describe, it } from 'vite-plus/test'

import { freshKimiTempStore, useKimiTempStore } from './kimi/harness'
import { mockKimiEndpoints } from './kimi/helpers'
import { expectCatalogCleared, expectCatalogEmpty, expectCatalogWithKimi } from './kimi/scenarios'

describe('kimi picker catalog', () => {
  useKimiTempStore()

  it('lists kimi models only while a kimi account is connected', async () => {
    await freshKimiTempStore('moko-kimi-catalog-')
    mockKimiEndpoints()

    await expectCatalogEmpty()

    const seeded = await expectCatalogWithKimi()

    await expectCatalogCleared(seeded)
  })
})
