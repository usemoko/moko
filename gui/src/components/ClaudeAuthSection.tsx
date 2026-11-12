import { useEffect, useReducer, useState } from 'react'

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
 *
 * @returns {React.JSX.Element} the Claude auth panel.
 */
export function ClaudeAuthSection() {
  const [, bump] = useReducer((count: number) => count + 1, 0)
  useEffect(() => subscribeClaudeAuth(bump), [])

  const auth = getClaudeAuthState()
  const [pasteInput, setPasteInput] = useState('')

  if (auth.status === 'logged-in') {
    return (
      <section aria-label="Claude">
        <p>Claude: signed in</p>
        <button type="button" onClick={() => void signOutClaude()}>
          Sign out of Claude
        </button>
      </section>
    )
  }

  if (auth.status === 'logging-in') {
    return (
      <section aria-label="Claude">
        <p>Claude: signing in… {auth.progress ?? ''}</p>
        <button type="button" onClick={() => void cancelClaudeLogin()}>
          Cancel
        </button>
        {auth.pastePending ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void submitClaudePaste(pasteInput)
              setPasteInput('')
            }}
          >
            <p>{auth.pastePending.message}</p>
            <input
              aria-label="Pasted authorization code or redirect URL"
              placeholder={auth.pastePending.placeholder ?? ''}
              value={pasteInput}
              onChange={(event) => setPasteInput(event.target.value)}
            />
            <button type="submit">Submit code</button>
          </form>
        ) : undefined}
      </section>
    )
  }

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
