import { API_KEY_PROVIDER_FACTORIES } from './provider-factories-apikey.js'
import { SUBSCRIPTION_PROVIDER_FACTORIES } from './provider-factories-subscription.js'

/**
 * The registered provider set (spec #21, tickets #27/#28/#29): pi-ai's OAuth
 * subscription providers (day one: anthropic's browser flow, openai-codex,
 * the ChatGPT Plus/Pro subscription, and kimi-coding's RFC 8628 device-code
 * flow) plus its API-key providers, which a pasted key unlocks
 * through the same login stream and account store. Registration is static —
 * a provider only appears in the picker catalog once a stored account
 * exists for it (the catalog walk is driven by credential-store rows), so
 * registering a factory never leaks an unauthenticated provider into the
 * picker.
 */

/** Provider factories registered on every session, in picker order. */
const PROVIDER_FACTORIES = [...SUBSCRIPTION_PROVIDER_FACTORIES, ...API_KEY_PROVIDER_FACTORIES]

export { PROVIDER_FACTORIES }
