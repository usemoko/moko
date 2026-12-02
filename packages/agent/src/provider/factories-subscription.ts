import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import { kimiCodingProvider } from '@earendil-works/pi-ai/providers/kimi-coding'
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex'

const SUBSCRIPTION_PROVIDER_FACTORIES = [anthropicProvider, openaiCodexProvider, kimiCodingProvider]

export { SUBSCRIPTION_PROVIDER_FACTORIES }
