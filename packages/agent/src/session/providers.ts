import type { Models, MutableModels } from '@earendil-works/pi-ai'

import { PROVIDER_FACTORIES } from '../provider/registry.js'

function registerProviders(models: MutableModels): void {
  for (const factory of PROVIDER_FACTORIES) {
    models.setProvider(factory())
  }
}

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
