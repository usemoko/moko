import { agentClient, ensureOk } from '../agent-client'
import { abortPendingLogin } from './login'
import { refreshAgentAuth } from './refresh'

let restored = false

async function restoreAgentSession(): Promise<void> {
  if (restored) {
    return
  }
  restored = true
  await refreshAgentAuth()
}

async function signOutAgent(provider?: string): Promise<void> {
  abortPendingLogin()
  await ensureOk(
    agentClient.auth.logout.$post({ json: provider === undefined ? null : { provider } }),
  )
  await refreshAgentAuth({ strict: true })
}

async function removeAgentAccount(provider: string, account: string): Promise<void> {
  await ensureOk(agentClient.auth.accounts.delete.$post({ json: { provider, account } }))
  await refreshAgentAuth()
}

export { removeAgentAccount, restoreAgentSession, signOutAgent }
