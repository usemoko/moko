import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import { deepseekProvider } from '@earendil-works/pi-ai/providers/deepseek'
import { googleProvider } from '@earendil-works/pi-ai/providers/google'
import { groqProvider } from '@earendil-works/pi-ai/providers/groq'
import { kimiCodingProvider } from '@earendil-works/pi-ai/providers/kimi-coding'
import { mistralProvider } from '@earendil-works/pi-ai/providers/mistral'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex'
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter'
import { togetherProvider } from '@earendil-works/pi-ai/providers/together'
import { xaiProvider } from '@earendil-works/pi-ai/providers/xai'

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
const PROVIDER_FACTORIES = [
  anthropicProvider,
  openaiCodexProvider,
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

export { PROVIDER_FACTORIES }
