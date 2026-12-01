import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import type { RenderResult } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { FocusRecap } from '../src/components/focus-recap'
import {
  ACTIVITY_AT,
  baseRecap,
  CHAT_A,
  CHAT_B,
  GENERATED_AT,
  installFocusFetch,
  WIRE_NULL,
} from './focus-recap-helpers'
import type { FocusPayload } from './focus-recap-helpers'

/**
 * FocusRecap load + chatId change (#90).
 */

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function renderLoaded(chatId: string): Promise<HTMLElement> {
  render(<FocusRecap chatId={chatId} />)
  return await screen.findByTestId('focus-recap')
}

function expectMountedRecap(root: HTMLElement): void {
  expect(within(root).getByText(/Read an explanation of derivatives/u)).toBeTruthy()
  expect(within(root).getByText(/You differentiated a polynomial independently/u)).toBeTruthy()
  expect(within(root).getByText(/Try a fresh product-rule problem/u)).toBeTruthy()
  expect(within(root).getByText(/fresh problem/iu)).toBeTruthy()
  expect(within(root).getByText(new Date(ACTIVITY_AT).toLocaleString())).toBeTruthy()
  expect(root.textContent).toContain(new Date(GENERATED_AT).toLocaleString())
}

function emptyChatB(): FocusPayload {
  return baseRecap(CHAT_B, {
    activity: { kind: 'empty', text: 'No activity yet.', createdAt: ACTIVITY_AT },
    claims: [],
    nextStep: WIRE_NULL,
    generatedAt: WIRE_NULL,
  })
}

function unfinishedChatA(): FocusPayload {
  return baseRecap(CHAT_A, {
    activity: {
      kind: 'unfinished-problem',
      text: 'Left “Integrate x^2” unfinished.',
      createdAt: ACTIVITY_AT,
    },
    claims: [],
    nextStep: WIRE_NULL,
    generatedAt: WIRE_NULL,
  })
}

/**
 * @param {RenderResult} view - render result
 * @param {{ method: string; path: string }[]} calls - fetch log
 * @returns {Promise<void>}
 */
async function switchToEmptyChatB(
  view: RenderResult,
  calls: { method: string; path: string }[],
): Promise<void> {
  view.rerender(<FocusRecap chatId={CHAT_B} />)
  const rootB = await screen.findByTestId('focus-recap')
  await waitFor(() => {
    expect(within(rootB).getByRole('heading', { name: 'No activity yet' })).toBeTruthy()
  })
  expect(within(rootB).getByText('No activity yet.')).toBeTruthy()
  expect(screen.queryByText(/Try a fresh product-rule problem/u)).toBeNull()
  expect(screen.queryByText(/You differentiated/u)).toBeNull()
  expect(calls.some((c) => c.path === `/chats/${CHAT_B}/focus` && c.method === 'GET')).toBe(true)
}

describe('FocusRecap load mount', () => {
  it('loads dated activity, claims, and one next step on mount', async () => {
    const byChat = new Map([[CHAT_A, baseRecap(CHAT_A)]])
    const { calls } = installFocusFetch({ byChat })
    const root = await renderLoaded(CHAT_A)
    await waitFor(() => {
      expect(within(root).getByText(/derivatives/u)).toBeTruthy()
    })
    expectMountedRecap(root)
    expect(
      calls.filter((c) => c.method === 'GET' && c.path === `/chats/${CHAT_A}/focus`),
    ).toHaveLength(1)
  })
})

describe('FocusRecap load chat change', () => {
  it('reloads when chatId changes and renders offline empty activity', async () => {
    const byChat = new Map([
      [CHAT_A, baseRecap(CHAT_A)],
      [CHAT_B, emptyChatB()],
    ])
    const { calls } = installFocusFetch({ byChat })
    const view = render(<FocusRecap chatId={CHAT_A} />)
    await screen.findByTestId('focus-recap')
    await waitFor(() => {
      expect(screen.getByText(/derivatives/u)).toBeTruthy()
    })
    await switchToEmptyChatB(view, calls)
  })
})

describe('FocusRecap load unfinished', () => {
  it('renders unfinished activity without inventing a next step', async () => {
    const byChat = new Map([[CHAT_A, unfinishedChatA()]])
    installFocusFetch({ byChat })
    const root = await renderLoaded(CHAT_A)
    await waitFor(() => {
      expect(within(root).getByText(/Integrate x\^2/u)).toBeTruthy()
    })
    expect(within(root).queryByRole('region', { name: 'Next step' })).toBeNull()
    expect(within(root).queryByText(/Try a fresh/u)).toBeNull()
  })
})
