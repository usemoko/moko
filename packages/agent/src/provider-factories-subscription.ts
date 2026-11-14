import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import { kimiCodingProvider } from '@earendil-works/pi-ai/providers/kimi-coding'
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex'

/**
 * pi-ai's OAuth subscription providers (spec #21, tickets #27/#28/#29):
 * anthropic's browser flow, openai-codex with the ChatGPT Plus/Pro
 * subscription, and kimi-coding's RFC 8628 device-code flow. These factories
 * come first in the picker registration order.
 */
const SUBSCRIPTION_PROVIDER_FACTORIES = [anthropicProvider, openaiCodexProvider, kimiCodingProvider]

export { SUBSCRIPTION_PROVIDER_FACTORIES }
