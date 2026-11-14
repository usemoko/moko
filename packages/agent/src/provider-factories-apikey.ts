import { deepseekProvider } from '@earendil-works/pi-ai/providers/deepseek'
import { googleProvider } from '@earendil-works/pi-ai/providers/google'
import { groqProvider } from '@earendil-works/pi-ai/providers/groq'
import { mistralProvider } from '@earendil-works/pi-ai/providers/mistral'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter'
import { togetherProvider } from '@earendil-works/pi-ai/providers/together'
import { xaiProvider } from '@earendil-works/pi-ai/providers/xai'

/**
 * pi-ai's API-key providers: a pasted key unlocks each through the same
 * login stream and account store as the subscription providers. These
 * factories follow the subscription set in the picker registration order.
 */
const API_KEY_PROVIDER_FACTORIES = [
  openaiProvider,
  openrouterProvider,
  groqProvider,
  deepseekProvider,
  xaiProvider,
  googleProvider,
  mistralProvider,
  togetherProvider,
]

export { API_KEY_PROVIDER_FACTORIES }
