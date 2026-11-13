import { useEffect, useReducer, useState } from 'react'

import type { AgentAuthState, ProviderAccount } from '../lib/agent-auth'
import {
  accountLabel,
  cancelAgentLogin,
  getAgentAuthState,
  PROVIDER_LABELS,
  signOutAgent,
  startAgentLogin,
  submitAgentLoginSelect,
  submitAgentPaste,
  subscribeAgentAuth,
} from '../lib/agent-auth'

/**
 * Provider account auth surface (spec #21, tickets #25/#27), mounted on the
 * /chat route: it renders the logged-out / logging-in / logged-in states and
 * drives the provider OAuth flows through the shared login SSE machinery —
 * the login-method select, the browser flow with paste-code fallback, and
 * the device-code flow. The panel is provider-agnostic: the day-one
 * providers (Claude, Codex) plug into the same panel.
 */

/**
 * Signed-in state: shows the signed-in accounts grouped by provider, with a
 * sign-out button per provider.
 *
 * @param {object} props - the panel props.
 * @param {ProviderAccount[]} props.accounts - the signed-in accounts.
 * @returns {React.JSX.Element} the logged-in panel.
 */
function LoggedInPanel({ accounts }: { accounts: ProviderAccount[] }) {
  const providers = [...new Set(accounts.map((account) => account.provider))]
  return (
    <section aria-label="Provider accounts">
      <ul>
        {accounts.map((account) => (
          <li key={account.key}>
            {accountLabel(account)} ({account.provider})
          </li>
        ))}
      </ul>
      {providers.map((provider) => (
        <button key={provider} type="button" onClick={() => void signOutAgent(provider)}>
          Sign out of {PROVIDER_LABELS[provider] ?? provider}
        </button>
      ))}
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

/**
 * The forwarded login-method select (e.g. browser vs device code): each
 * option is a button whose id answers the flow's pending prompt.
 *
 * @param {object} props - the select props.
 * @param {AgentAuthState} props.auth - the auth state holding the select.
 * @returns {React.JSX.Element} the select prompt.
 */
function LoginMethodSelect({ auth }: { auth: AgentAuthState }) {
  return (
    <div>
      <p>{auth.selectPrompt?.message}</p>
      {(auth.selectPrompt?.options ?? []).map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => void submitAgentLoginSelect(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function LoggingInPanel({ auth, pasteInput, onPasteInputChange }: PasteFormProps) {
  return (
    <section aria-label="Provider accounts">
      <p>Signing in… {auth.progress ?? ''}</p>
      <button type="button" onClick={() => void cancelAgentLogin()}>
        Cancel
      </button>
      {auth.selectPrompt ? <LoginMethodSelect auth={auth} /> : undefined}
      {auth.deviceCode ? (
        <p>
          Enter code <strong>{auth.deviceCode.userCode}</strong> at{' '}
          {auth.deviceCode.verificationUri}
        </p>
      ) : undefined}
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
      {Object.entries(PROVIDER_LABELS).map(([provider, label]) => (
        <button
          key={provider}
          type="button"
          onClick={() => {
            void startAgentLogin(provider)
          }}
        >
          Sign in with {label}
        </button>
      ))}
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
