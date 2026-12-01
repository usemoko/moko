/**
 * Agent-side Project grounding policy (#97): eligibility, confirmation copy,
 * and recipient labels. One route table — not repeated provider if-chains.
 * Session accounts and chat gates share this module; learning stays free of
 * HTTP/recipient concerns.
 */

import type { ProviderAccount } from '@moko/agent-contract'

type CredentialType = 'oauth' | 'api_key'

interface GroundingRoute {
  /** Whether this provider + credential type may receive source excerpts. */
  eligible: true
  /** Learner-facing recipient label for confirmation-required. */
  recipient: (account: ProviderAccount) => string
  /** Stable training / plan-allowance note for confirmation-required. */
  trainingNote: string
}

/** Key: `${provider}\\0${credentialType}`. */
const GROUNDING_ROUTES: Record<string, GroundingRoute> = {
  'openai\0oauth': {
    eligible: true,
    recipient: (account) =>
      account.email === undefined ? 'ChatGPT' : `ChatGPT (${account.email})`,
    trainingNote:
      'Only relevant source excerpts are sent. This uses your ChatGPT plan allowance. Training and data controls follow your ChatGPT account settings.',
  },
  'kimi-coding\0api_key': {
    eligible: true,
    recipient: () => 'Kimi For Coding',
    trainingNote:
      'Only relevant source excerpts are sent. This uses your Kimi For Coding plan allowance. Training opt-out is by email to Moonshot and applies prospectively only.',
  },
}

/**
 * Single sidecar eligibility predicate: only Sign in with ChatGPT
 * (`openai` + `oauth`) and Kimi For Coding (`kimi-coding` + `api_key`).
 * Session-level SIWC terminal blocks are applied by the account layer.
 *
 * @param {string} provider - provider id on the credential
 * @param {CredentialType} credentialType - oauth vs api_key
 * @returns {boolean} whether the pair may ground on Project sources
 */
function isGroundingEligible(provider: string, credentialType: CredentialType): boolean {
  return GROUNDING_ROUTES[`${provider}\0${credentialType}`] !== undefined
}

function routeFor(account: ProviderAccount): GroundingRoute | undefined {
  return GROUNDING_ROUTES[`${account.provider}\0${account.type}`]
}

/**
 * Learner-facing recipient label for confirmation-required.
 *
 * @param {ProviderAccount} account - selected provider account
 * @returns {string} recipient label
 */
function groundingRecipient(account: ProviderAccount): string {
  const route = routeFor(account)
  if (route !== undefined) {
    return route.recipient(account)
  }
  return `${account.provider} (${account.key})`
}

/**
 * Stable training / plan-allowance note for confirmation-required.
 *
 * @param {ProviderAccount} account - selected provider account
 * @returns {string} training note
 */
function groundingTrainingNote(account: ProviderAccount): string {
  const route = routeFor(account)
  if (route !== undefined) {
    return route.trainingNote
  }
  return 'Only relevant source excerpts are sent. The request uses your plan allowance.'
}

export { groundingRecipient, groundingTrainingNote, isGroundingEligible }
