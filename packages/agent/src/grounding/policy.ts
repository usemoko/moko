import type { ProviderAccount } from '@moko/agent-contract'

type CredentialType = 'oauth' | 'api_key'

interface GroundingRoute {
  eligible: true
  recipient: (account: ProviderAccount) => string
  trainingNote: string
}

const CHATGPT: GroundingRoute = {
  eligible: true,
  recipient: (account) => (account.email === undefined ? 'ChatGPT' : `ChatGPT (${account.email})`),
  trainingNote:
    'Only relevant source excerpts are sent. This uses your ChatGPT plan allowance. Training and data controls follow your ChatGPT account settings.',
}

const GROUNDING_ROUTES: Record<string, GroundingRoute> = {
  'openai\0oauth': CHATGPT,
  'openai-codex\0oauth': CHATGPT,
  'kimi-coding\0api_key': {
    eligible: true,
    recipient: () => 'Kimi For Coding',
    trainingNote:
      'Only relevant source excerpts are sent. This uses your Kimi For Coding plan allowance. Training opt-out is by email to Moonshot and applies prospectively only.',
  },
}

function isGroundingEligible(provider: string, credentialType: CredentialType): boolean {
  return GROUNDING_ROUTES[`${provider}\0${credentialType}`] !== undefined
}

function routeFor(account: ProviderAccount): GroundingRoute | undefined {
  return GROUNDING_ROUTES[`${account.provider}\0${account.type}`]
}

function groundingRecipient(account: ProviderAccount): string {
  const route = routeFor(account)
  if (route !== undefined) {
    return route.recipient(account)
  }
  return `${account.provider} (${account.key})`
}

function groundingTrainingNote(account: ProviderAccount): string {
  const route = routeFor(account)
  if (route !== undefined) {
    return route.trainingNote
  }
  return 'Only relevant source excerpts are sent. The request uses your plan allowance.'
}

export { groundingRecipient, groundingTrainingNote, isGroundingEligible }
