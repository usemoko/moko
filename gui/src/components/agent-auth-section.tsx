import { useState } from 'react'

import type { ProviderDescriptor, AgentAuthState, ProviderAccount } from '../lib/agent-auth'
import {
  accountLabel,
  cancelAgentLogin,
  PROVIDER_LABELS,
  removeAgentAccount,
  signOutAgent,
  startAgentLogin,
  submitAgentLoginSelect,
  submitAgentPaste,
} from '../lib/agent-auth'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

/**
 * Provider account auth surface (spec #21, tickets #25/#26/#27/#28/#29),
 * mounted on the /chat route: it renders the logged-out / logging-in /
 * logged-in states, drives the provider OAuth flows through the shared
 * login SSE machinery — the login-method select, the browser flow with
 * paste-code fallback, Kimi's RFC 8628 device-code flow (user code +
 * verification URI, cancellable) — plus the API-key input fallback, and
 * manages the account list — adding accounts per provider and removing one
 * account without disturbing its siblings. The panel is provider-agnostic;
 * the addable provider set comes from the sidecar's /auth/providers.
 */

/**
 * Signed-in state: every account with a per-account remove button, plus the
 * add-account controls.
 *
 * @param {object} props - the panel props.
 * @param {ProviderAccount[]} props.accounts - the signed-in accounts.
 * @param {ProviderDescriptor[]} [props.providers] - the addable providers.
 * @returns {React.JSX.Element} the logged-in panel.
 */
function LoggedInPanel({
  accounts,
  providers,
}: {
  accounts: ProviderAccount[]
  providers: ProviderDescriptor[] | undefined
}) {
  return (
    <section aria-label="Provider accounts">
      <ul>
        {accounts.map((account) => (
          <li key={`${account.provider}:${account.key}`}>
            {accountLabel(account)} ({account.provider})
            <button
              type="button"
              onClick={() => void removeAgentAccount(account.provider, account.key)}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      {providers ? <AddAccountForm providers={providers} /> : undefined}
      <button type="button" onClick={() => void signOutAgent()}>
        Sign out all
      </button>
    </section>
  )
}

/**
 * The add-account controls: pick a provider, then connect via subscription
 * OAuth or by pasting an API key (the same paste form the OAuth fallback
 * uses — the sidecar prompts for the key through the login stream).
 *
 * @param {object} props - the form props.
 * @param {ProviderDescriptor[]} props.providers - the addable providers.
 * @returns {React.JSX.Element} the add-account form.
 */
function AddAccountForm({ providers }: { providers: ProviderDescriptor[] }) {
  const [providerId, setProviderId] = useState(providers[0]?.id ?? '')
  const provider = providers.find((candidate) => candidate.id === providerId)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
      }}
    >
      <label>
        Provider
        <select value={providerId} onChange={(event) => setProviderId(event.target.value)}>
          {providers.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {PROVIDER_LABELS[candidate.id] ?? candidate.name}
            </option>
          ))}
        </select>
      </label>
      {provider?.authTypes.includes('oauth') ? (
        <button
          type="button"
          onClick={() => {
            void startAgentLogin(provider.id, 'oauth')
          }}
        >
          Connect
        </button>
      ) : undefined}
      {provider?.authTypes.includes('api_key') ? (
        <button
          type="button"
          onClick={() => {
            void startAgentLogin(provider.id, 'api_key')
          }}
        >
          Connect API key
        </button>
      ) : undefined}
    </form>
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
        aria-label="Pasted authorization code, redirect URL, or API key"
        placeholder={auth.pastePending?.placeholder ?? ''}
        value={pasteInput}
        onChange={(event) => onPasteInputChange(event.target.value)}
      />
      <button type="submit">Submit</button>
    </form>
  )
}

function LoggingInPanel({ auth, pasteInput, onPasteInputChange }: PasteFormProps) {
  return (
    <section aria-label="Provider accounts">
      <p>Signing in… {auth.progress ?? ''}</p>
      {auth.deviceCodePending ? (
        <p>
          Enter code <strong>{auth.deviceCodePending.userCode}</strong> at{' '}
          <a href={auth.deviceCodePending.verificationUri}>
            {auth.deviceCodePending.verificationUri}
          </a>
        </p>
      ) : undefined}
      <button type="button" onClick={() => void cancelAgentLogin()}>
        Cancel
      </button>
      {auth.selectPrompt ? <LoginMethodSelect auth={auth} /> : undefined}
      {auth.pastePending ? (
        <PasteForm auth={auth} pasteInput={pasteInput} onPasteInputChange={onPasteInputChange} />
      ) : undefined}
    </section>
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

function LoggedOutPanel({ auth }: { auth: AgentAuthState }) {
  return (
    <section aria-label="Provider accounts">
      <p>{auth.status === 'error' ? 'sign-in failed' : 'not signed in'}</p>
      {auth.error ? <p role="alert">{auth.error}</p> : undefined}
      {auth.providers ? <AddAccountForm providers={auth.providers} /> : undefined}
    </section>
  )
}

function ReLoginPanel({ accounts }: { accounts: AgentAuthState['reLogin'] }) {
  if (accounts.length === 0) {
    return
  }
  return (
    <section aria-label="Accounts that need sign-in">
      <ul>
        {accounts.map(({ provider, email, orgName }) => {
          const label = PROVIDER_LABELS[provider] ?? provider
          const identity = [email, orgName].filter(Boolean).join(' · ')
          return (
            <li key={`${provider}:${identity}`}>
              <p>
                {identity
                  ? `${label} (${identity}) needs you to sign in again.`
                  : `${label} needs you to sign in again.`}
              </p>
              <button type="button" onClick={() => void startAgentLogin(provider, 'oauth')}>
                Sign in again to {label}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * Renders the provider account auth panel for the current auth state.
 *
 * @returns {React.JSX.Element} the auth panel.
 */
export function AgentAuthSection() {
  const auth = useAgentAuthSnapshot()
  const [pasteInput, setPasteInput] = useState('')

  if (auth.status === 'logging-in') {
    return <LoggingInPanel auth={auth} pasteInput={pasteInput} onPasteInputChange={setPasteInput} />
  }
  return (
    <>
      <ReLoginPanel accounts={auth.reLogin} />
      {auth.status === 'logged-in' ? (
        <LoggedInPanel accounts={auth.accounts} providers={auth.providers} />
      ) : (
        <LoggedOutPanel auth={auth} />
      )}
    </>
  )
}
