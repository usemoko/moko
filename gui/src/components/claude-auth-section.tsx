import { useEffect, useReducer, useState } from 'react'

import type { ClaudeAuthState } from '../lib/claude-auth'
import {
  cancelClaudeLogin,
  getClaudeAuthState,
  signOutClaude,
  startClaudeLogin,
  submitClaudePaste,
  subscribeClaudeAuth,
} from '../lib/claude-auth'

/**
 * Claude auth surface for the future /chat entry (spec #18). Temporary home
 * on the index route until the /chat route lands in ticket #19; it renders
 * the logged-out / logging-in / logged-in states and drives the browser
 * login flow plus the paste fallback.
 */

/**
 * Signed-in state: shows a sign-out button.
 *
 * @returns {React.JSX.Element} the logged-in panel.
 */
function LoggedInPanel() {
  return (
    <section aria-label="Claude">
      <p>Claude: signed in</p>
      <button type="button" onClick={() => void signOutClaude()}>
        Sign out of Claude
      </button>
    </section>
  )
}

interface PasteFormProps {
  auth: ClaudeAuthState
  pasteInput: string
  onPasteInputChange: (input: string) => void
}

function PasteForm({ auth, pasteInput, onPasteInputChange }: PasteFormProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submitClaudePaste(pasteInput)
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
    <section aria-label="Claude">
      <p>Claude: signing in… {auth.progress ?? ''}</p>
      <button type="button" onClick={() => void cancelClaudeLogin()}>
        Cancel
      </button>
      {auth.pastePending ? (
        <PasteForm auth={auth} pasteInput={pasteInput} onPasteInputChange={onPasteInputChange} />
      ) : undefined}
    </section>
  )
}

function LoggedOutPanel({ auth }: { auth: ClaudeAuthState }) {
  return (
    <section aria-label="Claude">
      <p>Claude: {auth.status === 'error' ? 'sign-in failed' : 'not signed in'}</p>
      {auth.error ? <p role="alert">{auth.error}</p> : undefined}
      <button
        type="button"
        onClick={() => {
          void startClaudeLogin()
        }}
      >
        Sign in with Claude
      </button>
    </section>
  )
}

/**
 * Renders the Claude auth panel for the current auth state.
 *
 * @returns {React.JSX.Element} the Claude auth panel.
 */
export function ClaudeAuthSection() {
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribeClaudeAuth(bump), [])

  const auth = getClaudeAuthState()
  const [pasteInput, setPasteInput] = useState('')

  if (auth.status === 'logged-in') {
    return <LoggedInPanel />
  }
  if (auth.status === 'logging-in') {
    return <LoggingInPanel auth={auth} pasteInput={pasteInput} onPasteInputChange={setPasteInput} />
  }
  return <LoggedOutPanel auth={auth} />
}
