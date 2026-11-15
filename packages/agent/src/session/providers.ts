import type { Models, MutableModels } from '@earendil-works/pi-ai'

import { PROVIDER_FACTORIES } from '../provider/registry.js'

/**
 * Registers every supported provider on the pi Models collection.
 *
 * @param {MutableModels} models - the pi Models collection.
 * @returns {void}
 */
function registerProviders(models: MutableModels): void {
  for (const factory of PROVIDER_FACTORIES) {
    models.setProvider(factory())
  }
}

/**
 * The addable providers exposed to the gui: id, display name, and the auth
 * types their pi-ai `ProviderAuth` supports (driving the add-account UI's
 * OAuth vs API-key choice). Derived from the registered providers so it
 * stays truthful as the set grows.
 *
 * @param {Models} models - the pi Models collection.
 * @returns {{ id: string; name: string; authTypes: ('oauth' | 'api_key')[] }[]} the provider list.
 */
function listProviderOptions(
  models: Models,
): { id: string; name: string; authTypes: ('oauth' | 'api_key')[] }[] {
  return models.getProviders().map((provider) => {
    const authTypes: ('oauth' | 'api_key')[] = []
    if (provider.auth.oauth) {
      authTypes.push('oauth')
    }
    if (provider.auth.apiKey) {
      authTypes.push('api_key')
    }
    return { id: provider.id, name: provider.name, authTypes }
  })
}

export { listProviderOptions, registerProviders }
