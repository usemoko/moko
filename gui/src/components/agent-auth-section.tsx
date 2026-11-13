import { useEffect, useReducer, useState } from 'react'

import type { AgentAuthState, ProviderAccount } from '../lib/agent-auth'
import {
  accountKey,
  accountLabel,
  cancelAgentLogin,
  getAgentAuthState,
  signOutAgent,
  startAgentLogin,
  submitAgentPaste,
  subscribeAgentAuth,
} from '../lib/agent-auth'

/**
 * Provider account auth surface (spec #21, ticket #25), mounted on the /chat
 * route: it renders the logged-out / logging-in / logged-in states and
 * drives the browser login flow plus the paste-code fallback. The panel is
 * provider-agnostic — the day-one provider set is anthropic (Claude), and
 * additional providers plug into the same panel.
 */

/**
 * Signed-in state: shows the signed-in accounts and a sign-out button.
 *
 * @param {object} props - the panel props.
 * @param {ProviderAccount[]} props.accounts - the signed-in accounts.
 * @returns {React.JSX.Element} the logged-in panel.
 */
function LoggedInPanel({ accounts }: { accounts: ProviderAccount[] }) {
  return (
    <section aria-label="Provider accounts">
      <ul>
        {accounts.map((account) => (
          <li key={accountKey(account)}>
            {accountLabel(account)} ({account.provider})
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => void signOutAgent()}>
        Sign out
      </button>
    </section>
  )
}

interface PasteFormProps {
  auth: AgentAuthState
  pasteInput: string
  onPasteInputChange: (input: string) => void
}

function PasteForm({ auth, pasteInput, onPasteInputChange }: PasteFormProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submitAgentPaste(pasteInput)
        onPasteInputChange('')
      }}
    >
      <p>{auth.pastePending?.message}</p>
      <input
        aria-label="Pasted authorization code or redirect URL"
        placeholder={auth.pastePending?.placeholder ?? ''}
        value={pasteInput}
        onChange={(event) => onPasteInputChange(event.target.value)}
      />
      <button type="submit">Submit code</button>
    </form>
  )
}

function LoggingInPanel({ auth, pasteInput, onPasteInputChange }: PasteFormProps) {
  return (
    <section aria-label="Provider accounts">
      <p>Signing in… {auth.progress ?? ''}</p>
      <button type="button" onClick={() => void cancelAgentLogin()}>
        Cancel
      </button>
      {auth.pastePending ? (
        <PasteForm auth={auth} pasteInput={pasteInput} onPasteInputChange={onPasteInputChange} />
      ) : undefined}
    </section>
  )
}

function LoggedOutPanel({ auth }: { auth: AgentAuthState }) {
  return (
    <section aria-label="Provider accounts">
      <p>{auth.status === 'error' ? 'sign-in failed' : 'not signed in'}</p>
      {auth.error ? <p role="alert">{auth.error}</p> : undefined}
      <button
        type="button"
        onClick={() => {
          void startAgentLogin()
        }}
      >
        Sign in with Claude
      </button>
    </section>
  )
}

/**
 * Renders the provider account auth panel for the current auth state.
 *
 * @returns {React.JSX.Element} the auth panel.
 */
export function AgentAuthSection() {
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribeAgentAuth(bump), [])

  const auth = getAgentAuthState()
  const [pasteInput, setPasteInput] = useState('')

  if (auth.status === 'logged-in') {
    return <LoggedInPanel accounts={auth.accounts} />
  }
  if (auth.status === 'logging-in') {
    return <LoggingInPanel auth={auth} pasteInput={pasteInput} onPasteInputChange={setPasteInput} />
  }
  return <LoggedOutPanel auth={auth} />
}
