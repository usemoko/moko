import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { AccountList } from '../src/components/account-list'
import { ProviderList } from '../src/components/provider-list'
import {
  cancelAgentLogin,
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
    startAgentLogin: vi.fn(async () => {}),
    cancelAgentLogin: vi.fn(async () => {}),
    submitAgentPaste: vi.fn(async () => {}),
    removeAgentAccount: vi.fn(async () => {}),
    signOutAgent: vi.fn(async () => {}),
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
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('ProviderList', () => {
  it('renders providers with descriptions', () => {
    seed({})
    render(<ProviderList />)
    expect(screen.getByText('Claude')).toBeTruthy()
    expect(screen.getByText('Sign in with your subscription or an API key')).toBeTruthy()
    expect(screen.getByText('Use an API key')).toBeTruthy()
  })

  it('expands a row and starts oauth login', () => {
    seed({})
    render(<ProviderList />)
    fireEvent.click(screen.getByRole('button', { name: /Claude/u }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue in browser' }))
    expect(startAgentLogin).toHaveBeenCalledWith('anthropic', 'oauth')
  })

  it('renders the device code and cancels', () => {
    seed({
      status: 'logging-in',
      progress: 'Waiting',
      deviceCodePending: { userCode: 'ABCD-1234', verificationUri: 'https://example.com/device' },
    })
    render(<ProviderList />)
    expect(screen.getByText('ABCD-1234')).toBeTruthy()
    expect(screen.getByText('Waiting')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(cancelAgentLogin).toHaveBeenCalled()
  })

  it('submits the paste form and clears it', () => {
    seed({ status: 'logging-in', pastePending: { message: 'Paste it', placeholder: 'code' } })
    render(<ProviderList />)
    const input = screen.getByLabelText('Pasted authorization code, redirect URL, or API key')
    fireEvent.change(input, { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(submitAgentPaste).toHaveBeenCalledWith('secret')
    expect((input as HTMLInputElement).value).toBe('')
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

  it('shows Selected badge and removes an account', async () => {
    seed({
      status: 'logged-in',
      accounts: [account],
      selection: { provider: 'anthropic', account: 'a1', model: 'm' },
    })
    render(<AccountList />)
    expect(screen.getByText('Selected')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Actions for/u }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }))
    expect(removeAgentAccount).toHaveBeenCalledWith('anthropic', 'a1')
  })

  it('shows Reconnect for re-login accounts', () => {
    seed({
      status: 'logged-in',
      reLogin: [{ provider: 'anthropic', email: 'me@example.com', cause: 'expired' }],
    })
    render(<AccountList />)
    expect(screen.getByText('Needs sign-in')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(startAgentLogin).toHaveBeenCalledWith('anthropic', 'oauth')
  })

  it('signs out after confirming', async () => {
    seed({ status: 'logged-in' })
    render(<AccountList />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out of all accounts' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(signOutAgent).toHaveBeenCalled()
  })
})
