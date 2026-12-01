import type { ActiveModelSelection, ChatConfirmationRequiredPayload } from '@moko/agent-contract'

import type { AgentSession } from '../session.js'
import { groundingRecipient } from './policy.js'

async function reusedAttemptConfirmation(
  session: AgentSession,
  selection: ActiveModelSelection,
  projectId: string,
  origins: readonly { originProjectId: string; originProject: string }[],
): Promise<Extract<ChatConfirmationRequiredPayload, { dataKind: 'reused-attempts' }>> {
  const account = (await session.listAccounts()).find(
    (entry) => entry.provider === selection.provider && entry.key === selection.account,
  )
  return {
    projectId,
    provider: selection.provider,
    account: selection.account,
    dataKind: 'reused-attempts',
    recipient:
      account === undefined
        ? `${selection.provider} (${selection.account})`
        : account.type === 'api_key' && account.groundingEligible
          ? `${groundingRecipient(account)} (…${account.key.slice(-6)})`
          : groundingRecipient(account),
    trainingNote:
      'Only relevant submitted problems, responses, help, feedback and corrections are included. The provider’s account settings and terms apply.',
    originProjects: [
      ...new Map(origins.map((origin) => [origin.originProjectId, origin.originProject])).values(),
    ],
  }
}

export { reusedAttemptConfirmation }
