import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { FocusRecap } from '../src/components/focus-recap'
import {
  ATTEMPT_ID,
  baseRecap,
  CHAT_A,
  GENERATED_AT,
  installFocusFetch,
  sseResponse,
} from './focus-recap-helpers'
import type { FocusPayload } from './focus-recap-helpers'

/**
 * FocusRecap Refresh SSE seams (#90).
 */

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function afterRefreshRecap(): FocusPayload {
  return baseRecap(CHAT_A, {
    claims: [{ text: 'After refresh claim.', attemptIds: [ATTEMPT_ID] }],
    nextStep: { kind: 'sticking-point', text: 'Revisit the chain rule gap.' },
    generatedAt: GENERATED_AT + 5000,
  })
}

function installSuccessfulRefresh(byChat: Map<string, FocusPayload>) {
  let refreshed = false
  const { calls } = installFocusFetch({
    byChat,
    refresh: () => {
      refreshed = true
      byChat.set(CHAT_A, afterRefreshRecap())
      return sseResponse([
        {
          event: 'done',
          data: {
            text: '',
            provider: 'anthropic',
            account: 'acct-1',
            model: 'claude-sonnet-4-5',
          },
        },
      ])
    },
  })
  return { calls, wasRefreshed: () => refreshed }
}

function beforeRefreshMap(): Map<string, FocusPayload> {
  return new Map([
    [
      CHAT_A,
      baseRecap(CHAT_A, {
        claims: [{ text: 'Before refresh claim.', attemptIds: [ATTEMPT_ID] }],
        nextStep: { kind: 'continue', text: 'Keep going with the same thread.' },
      }),
    ],
  ])
}

function clickRefresh(root: HTMLElement): void {
  fireEvent.click(within(root).getByRole('button', { name: 'Refresh' }))
}

function expectSuccessfulRefreshCalls(calls: { method: string; path: string }[]): void {
  expect(
    calls.some((c) => c.method === 'POST' && c.path === `/chats/${CHAT_A}/focus/refresh`),
  ).toBe(true)
  expect(
    calls.filter((c) => c.method === 'GET' && c.path === `/chats/${CHAT_A}/focus`).length,
  ).toBeGreaterThanOrEqual(2)
}

/**
 * @param {HTMLElement} root - recap root
 * @param {() => boolean} wasRefreshed - flag
 * @returns {Promise<void>}
 */
async function awaitRefreshUi(root: HTMLElement, wasRefreshed: () => boolean): Promise<void> {
  await waitFor(() => {
    expect(wasRefreshed()).toBe(true)
  })
  await waitFor(() => {
    expect(within(root).getByText(/After refresh claim/u)).toBeTruthy()
  })
  expect(within(root).getByText(/Revisit the chain rule gap/u)).toBeTruthy()
  expect(within(root).queryByText(/Before refresh claim/u)).toBeNull()
}

describe('FocusRecap refresh success', () => {
  it('Refresh posts SSE refresh then reloads an updated recap on done', async () => {
    const byChat = beforeRefreshMap()
    const { calls, wasRefreshed } = installSuccessfulRefresh(byChat)
    render(<FocusRecap chatId={CHAT_A} />)
    const root = await screen.findByTestId('focus-recap')
    await waitFor(() => {
      expect(within(root).getByText(/Before refresh claim/u)).toBeTruthy()
    })
    clickRefresh(root)
    await awaitRefreshUi(root, wasRefreshed)
    expectSuccessfulRefreshCalls(calls)
  })
})

describe('FocusRecap refresh failure', () => {
  it('refresh failure leaves the stored recap visible and shows a safe error', async () => {
    const byChat = new Map([[CHAT_A, baseRecap(CHAT_A)]])
    installFocusFetch({
      byChat,
      refresh: () =>
        sseResponse([
          {
            event: 'error',
            data: { message: 'provider unavailable for focus refresh' },
          },
        ]),
    })
    render(<FocusRecap chatId={CHAT_A} />)
    const root = await screen.findByTestId('focus-recap')
    await waitFor(() => {
      expect(within(root).getByText(/You differentiated a polynomial independently/u)).toBeTruthy()
    })
    clickRefresh(root)
    await waitFor(() => {
      expect(within(root).getByRole('alert').textContent).toMatch(/provider unavailable/iu)
    })
    expect(within(root).getByText(/You differentiated a polynomial independently/u)).toBeTruthy()
    expect(within(root).getByText(/Try a fresh product-rule problem/u)).toBeTruthy()
  })
})
