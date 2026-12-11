import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { AccountList } from '../src/components/account-list'
import { ProviderList } from '../src/components/provider-list'
import {
  cancelAgentLogin,
  refreshAgentProviders,
  removeAgentAccount,
  signOutAgent,
  startAgentLogin,
  submitAgentPaste,
} from '../src/lib/agent-auth'
import type { AgentAuthState, ProviderAccount } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'

vi.mock('../src/lib/agent-auth', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    startAgentLogin: vi.fn(async () => undefined),
    cancelAgentLogin: vi.fn(async () => undefined),
    refreshAgentProviders: vi.fn(async () => undefined),
    submitAgentPaste: vi.fn(async () => undefined),
    removeAgentAccount: vi.fn(async () => undefined),
    signOutAgent: vi.fn(async () => undefined),
  }
})

const PROVIDERS: AgentAuthState['providers'] = [
  { id: 'anthropic', name: 'Claude', authTypes: ['oauth', 'api_key'] },
  { id: 'openrouter', name: 'OpenRouter', authTypes: ['api_key'] },
]

function seed(partial: Partial<AgentAuthState>) {
  setAgentAuthState({
    status: 'logged-out',
    accounts: [],
    reLogin: [],
    providers: PROVIDERS,
    ...partial,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('ProviderList', () => {
  it('renders a tile per provider', () => {
    seed({})
    render(<ProviderList />)
    expect(screen.getByRole('button', { name: /Claude/u })).toBeTruthy()
    expect(screen.getByRole('button', { name: /OpenRouter/u })).toBeTruthy()
  })

  it('opens a provider and starts oauth login', async () => {
    seed({})
    render(<ProviderList />)
    fireEvent.click(screen.getByRole('button', { name: /Claude/u }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue in browser' }))
    expect(startAgentLogin).toHaveBeenCalledWith('anthropic', 'oauth')
  })

  it('keeps the device code under the initiating provider when filtering', async () => {
    seed({
      providers: [
        ...PROVIDERS!,
        ...['groq', 'deepseek', 'xai', 'google', 'mistral', 'together', 'openai'].map((id) => ({
          id,
          name: id,
          authTypes: ['api_key' as const],
        })),
      ],
      login: {
        provider: 'anthropic',
        progress: 'Waiting',
        prompt: {
          id: 1,
          event: 'device_code',
          data: { userCode: 'ABCD-1234', verificationUri: 'https://example.com/device' },
        },
      },
    })
    render(<ProviderList />)
    const login = within(screen.getByRole('region', { name: 'Signing in to Claude' }))
    expect(login.getByText('ABCD-1234')).toBeTruthy()
    expect(login.getByRole('link', { name: 'Open verification page' })).toBeTruthy()
    fireEvent.click(login.getByRole('button', { name: 'Cancel' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Search providers' }), {
      target: { value: 'OpenRouter' },
    })
    expect(screen.getByRole('region', { name: 'Signing in to Claude' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /OpenRouter/u }))
    const otherAction = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Use an API key',
    })
    expect(otherAction.disabled).toBe(true)
    expect(cancelAgentLogin).toHaveBeenCalled()
  })

  it('offers manual copying if the clipboard rejects a device code', async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error('Clipboard access denied'))
    vi.stubGlobal('navigator', { userAgent: navigator.userAgent, clipboard: { writeText } })
    seed({
      login: {
        provider: 'anthropic',
        prompt: {
          id: 1,
          event: 'device_code',
          data: { userCode: 'ABCD-1234', verificationUri: 'https://example.com/device' },
        },
      },
    })
    render(<ProviderList />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
    expect(await screen.findByText(/copy it manually/u)).toBeTruthy()
    expect(screen.queryByText('Code copied.')).toBeNull()
  })

  it('preserves a rejected paste and clears it only after a successful retry', async () => {
    vi.mocked(submitAgentPaste).mockRejectedValueOnce(new Error('expired prompt'))
    seed({
      login: {
        provider: 'anthropic',
        prompt: { id: 1, event: 'paste', data: { message: 'Paste your API key' } },
      },
    })
    render(<ProviderList />)
    const input = screen.getByLabelText<HTMLInputElement>('Paste your API key')
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'example-key' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Try again')
    expect(input.value).toBe('example-key')
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(input.value).toBe(''))
    expect(submitAgentPaste).toHaveBeenLastCalledWith('example-key')
  })

  it('offers recovery when the provider catalog fails to load', async () => {
    seed({ providers: undefined, providersError: true })
    render(<ProviderList />)
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t load providers.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(refreshAgentProviders).toHaveBeenCalled())
  })

  it('shows the error alert', () => {
    seed({ status: 'error', error: 'boom' })
    render(<ProviderList />)
    expect(screen.getByText("Couldn't connect. Try again.")).toBeTruthy()
    expect(screen.getByText('boom')).toBeTruthy()
  })
})

describe('AccountList', () => {
  const account: ProviderAccount = {
    provider: 'anthropic',
    type: 'oauth',
    key: 'a1',
    email: 'me@example.com',
    groundingEligible: false,
  }

  it('highlights the selected account and removes it', async () => {
    seed({
      status: 'logged-in',
      accounts: [account],
      selection: { provider: 'anthropic', account: 'a1', model: 'm' },
    })
    render(<AccountList />)
    expect(screen.getByRole('img', { name: 'Selected' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Claude/u }))
    const remove = await screen.findByRole('button', { name: 'Remove me@example.com' })
    expect(remove.closest('li')?.getAttribute('aria-current')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Remove me@example.com' }))
    expect(removeAgentAccount).toHaveBeenCalledWith('anthropic', 'a1')
  })

  it('shows Reconnect for re-login accounts', async () => {
    seed({
      status: 'logged-in',
      reLogin: [{ provider: 'anthropic', email: 'me@example.com', cause: 'expired' }],
    })
    render(<AccountList />)
    expect(screen.getByText('Needs sign-in')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Claude/u }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }))
    expect(startAgentLogin).toHaveBeenCalledWith('anthropic', 'oauth')
  })

  it('signs out after confirming', async () => {
    seed({ status: 'logged-in', accounts: [account] })
    render(<AccountList />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out of all accounts' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(signOutAgent).toHaveBeenCalled()
  })
})
