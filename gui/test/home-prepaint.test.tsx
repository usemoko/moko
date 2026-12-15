import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { capturePrepaint, forgetPrepaintDraft, readPrepaintDraft } from '../src/lib/home-prepaint'
import { readSnapshot } from '../src/lib/startup-snapshot'
import { renderApp } from './render-app'

const ACCOUNTS = [{ provider: 'anthropic', type: 'oauth' as const, key: 'a', email: 'l@x.com' }]
const SELECTION = { provider: 'anthropic', account: 'a', model: 'm' }
const LOGGED_IN = { status: 'logged-in' as const, accounts: ACCOUNTS, reLogin: [] }
const RELOGIN = [{ provider: 'anthropic', email: 'l@x.com', cause: 'expired' }]
const SAVE_WAIT_MS = 1600

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installSidecar(
  options: { reLogin?: unknown[]; listFails?: boolean; signedOut?: boolean } = {},
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const path = new URL(raw, 'http://127.0.0.1:8788').pathname
      if (path === '/chats') {
        return options.listFails ? json({ error: 'offline' }, 500) : json({ chats: [] })
      }
      if (path === '/projects') return json({ projects: [] })
      if (path === '/auth/status' && options.signedOut) {
        return json({ accounts: [], reLogin: [], selection: null })
      }
      if (path === '/auth/status') {
        return json({ accounts: ACCOUNTS, reLogin: options.reLogin ?? [], selection: SELECTION })
      }
      if (path === '/auth/providers') return json({ providers: [] })
      if (path === '/auth/models') return json({ providers: [] })
      return json({ error: 'unhandled' }, 404)
    }),
  )
}

function prepaintMessageBox(): HTMLTextAreaElement {
  const root = document.createElement('div')
  root.id = 'root'
  root.innerHTML =
    '<form><textarea aria-label="Message"></textarea><button type="submit">Send</button></form>'
  document.body.append(root)
  document.documentElement.setAttribute('data-prerendered', '')
  const box = root.querySelector('textarea')
  if (box === null) throw new Error('missing message box')
  return box
}

function savedPrepaint(): string | undefined {
  return readSnapshot('moko.home-prepaint', (data): data is string => typeof data === 'string')
}

function waitForSaveWindow(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, SAVE_WAIT_MS))
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  forgetPrepaintDraft()
  document.querySelector('#root')?.remove()
  document.documentElement.removeAttribute('data-prerendered')
  localStorage.clear()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('home pre-paint', () => {
  it('moves text, selection and focus from the pre-painted message box into the composer', async () => {
    const box = prepaintMessageBox()
    box.focus()
    capturePrepaint()
    box.value = 'hello world'
    box.setSelectionRange(2, 5)
    document.querySelector('#root')?.remove()
    document.documentElement.removeAttribute('data-prerendered')
    setAgentAuthState({ ...LOGGED_IN, selection: SELECTION })
    installSidecar()

    renderApp('/')

    const composer = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Message' })
    expect(composer.value).toBe('hello world')
    await waitFor(() => expect(document.activeElement).toBe(composer))
    expect([composer.selectionStart, composer.selectionEnd]).toEqual([2, 5])
  })

  it('carries nothing when the pre-painted message box was left alone', () => {
    prepaintMessageBox()
    capturePrepaint()
    expect(readPrepaintDraft()).toBeUndefined()
  })

  it('saves the home screen once signed in with the chat list loaded', async () => {
    vi.stubEnv('DEV', false)
    prepaintMessageBox().textContent = 'typed draft'
    setAgentAuthState({ ...LOGGED_IN, selection: SELECTION })
    installSidecar()

    renderApp('/')

    await waitFor(() => expect(savedPrepaint()).toBeDefined(), { timeout: 4000 })
    expect(savedPrepaint()).not.toContain('typed draft')
  })

  it('does not save the home screen while a re-login is pending', async () => {
    vi.stubEnv('DEV', false)
    prepaintMessageBox()
    setAgentAuthState({ ...LOGGED_IN, selection: SELECTION, reLogin: RELOGIN })
    installSidecar({ reLogin: RELOGIN })

    renderApp('/')

    await screen.findByText('Your account needs to sign in again.')
    await waitForSaveWindow()
    expect(savedPrepaint()).toBeUndefined()
  })

  it('does not save the home screen when the chat list fails to load', async () => {
    vi.stubEnv('DEV', false)
    prepaintMessageBox()
    setAgentAuthState({ ...LOGGED_IN, selection: SELECTION })
    installSidecar({ listFails: true })

    renderApp('/')

    await waitForSaveWindow()
    expect(savedPrepaint()).toBeUndefined()
  })

  it('does not save the home screen while signed out', async () => {
    vi.stubEnv('DEV', false)
    prepaintMessageBox()
    installSidecar({ signedOut: true })

    renderApp('/')

    await waitForSaveWindow()
    expect(savedPrepaint()).toBeUndefined()
  })
})
