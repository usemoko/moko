import type { Models, MutableModels } from '@earendil-works/pi-ai'
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import { deepseekProvider } from '@earendil-works/pi-ai/providers/deepseek'
import { googleProvider } from '@earendil-works/pi-ai/providers/google'
import { groqProvider } from '@earendil-works/pi-ai/providers/groq'
import { kimiCodingProvider } from '@earendil-works/pi-ai/providers/kimi-coding'
import { mistralProvider } from '@earendil-works/pi-ai/providers/mistral'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter'
import { togetherProvider } from '@earendil-works/pi-ai/providers/together'
import { xaiProvider } from '@earendil-works/pi-ai/providers/xai'

/**
 * The registered provider set (spec #21, tickets #28/#29): pi-ai's OAuth
 * subscription providers (day one: anthropic's browser flow, kimi-coding's
 * RFC 8628 device-code flow; codex lands with its own ticket) plus its
 * API-key providers, which a pasted key unlocks through the same login
 * stream and account store. Registration is static — a provider only
 * appears in the picker catalog once a stored account exists for it (the
 * catalog walk is driven by credential-store rows), so registering a
 * factory never leaks an unauthenticated provider into the picker.
 */

/** Provider factories registered on every session, in picker order. */
const PROVIDER_FACTORIES = [
  anthropicProvider,
  kimiCodingProvider,
  openaiProvider,
  openrouterProvider,
  groqProvider,
  deepseekProvider,
  xaiProvider,
  googleProvider,
  mistralProvider,
  togetherProvider,
]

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
