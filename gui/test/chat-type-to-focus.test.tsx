import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'

import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { installGroundedSidecar, openProjectChat } from './grounded-chat-helpers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

it('sends typing anywhere in a Project chat to the composer', async () => {
  installGroundedSidecar()
  await openProjectChat()
  const message = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' })
  await waitFor(() => expect(message.disabled).toBe(false))
  act(() => document.body.focus())

  fireEvent.keyDown(document.body, { key: 'Q' })

  expect(document.activeElement).toBe(message)
  expect(message.value).toBe('Q')
})
