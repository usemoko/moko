import { deepseekProvider } from '@earendil-works/pi-ai/providers/deepseek'
import { googleProvider } from '@earendil-works/pi-ai/providers/google'
import { groqProvider } from '@earendil-works/pi-ai/providers/groq'
import { mistralProvider } from '@earendil-works/pi-ai/providers/mistral'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter'
import { togetherProvider } from '@earendil-works/pi-ai/providers/together'
import { xaiProvider } from '@earendil-works/pi-ai/providers/xai'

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
