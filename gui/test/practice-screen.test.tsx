import type { PracticeProblem } from '@moko/agent-contract'
import { SidebarProvider } from '@moko/ui/components/sidebar'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import { PracticeFocus as BarePracticeFocus } from '../src/components/practice-focus'
import type { PracticeFocusProps } from '../src/components/practice-focus'
import { ShellSlotsProvider } from '../src/components/shell-slots'

const PROBLEM: PracticeProblem = {
  id: '660e8400-e29b-41d4-a716-446655440010',
  chatId: '550e8400-e29b-41d4-a716-446655440000',
  status: 'active',
  statement: 'Name two causes of stale reads across replicas.',
  draft: '',
}

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
      onchange: null,
    }),
  })
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

function Harness(props: PracticeFocusProps) {
  const [header, setHeader] = useState<HTMLElement | undefined>(undefined)
  return (
    <SidebarProvider>
      <ShellSlotsProvider elements={{ header }}>
        <div ref={(node) => setHeader(node ?? undefined)} />
        <BarePracticeFocus {...props} />
      </ShellSlotsProvider>
    </SidebarProvider>
  )
}

function renderActive(onAction = vi.fn(async () => undefined)) {
  render(
    <Harness
      problem={PROBLEM}
      busy={false}
      onStart={vi.fn()}
      onAction={onAction}
      onBack={vi.fn()}
    />,
  )
  return onAction
}

async function openRevealDialog(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'More practice actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Reveal solution' }))
  await screen.findByText('Reveal the solution?')
}

describe('Practice reveal dialog', () => {
  it('requires a second click to reveal', async () => {
    const onAction = renderActive()
    await openRevealDialog()
    expect(onAction).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Reveal' }))
    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(PROBLEM.id, { action: 'reveal' })
    })
  })

  it('sends nothing on Keep trying', async () => {
    const onAction = renderActive()
    await openRevealDialog()

    fireEvent.click(screen.getByRole('button', { name: 'Keep trying' }))
    await waitFor(() => {
      expect(screen.queryByText('Reveal the solution?')).toBeNull()
    })
    expect(onAction).not.toHaveBeenCalled()
  })

  it('sends solution-seen from the link', async () => {
    const onAction = renderActive()
    await openRevealDialog()

    fireEvent.click(screen.getByRole('button', { name: "I've already seen it elsewhere" }))
    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(PROBLEM.id, { action: 'solution-seen' })
    })
  })
})

describe('Practice response field', () => {
  it('submits on Cmd+Enter', async () => {
    const onAction = renderActive()
    const box = screen.getByRole('textbox', { name: 'Your response and reasoning' })
    fireEvent.change(box, { target: { value: ' my answer ' } })
    fireEvent.keyDown(box, { key: 'Enter', metaKey: true })

    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(PROBLEM.id, {
        action: 'submit',
        response: 'my answer',
      })
    })
  })

  it('shows an error and focuses the textarea on empty submit', async () => {
    const onAction = renderActive()
    fireEvent.click(screen.getByRole('button', { name: 'Submit response' }))

    expect((await screen.findByRole('alert')).textContent).toMatch(/Write your reasoning/)
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Your response and reasoning' }),
    )
    expect(onAction).not.toHaveBeenCalled()
  })

  it('autosaves the draft after the debounce', async () => {
    vi.useFakeTimers()
    const onAction = renderActive()
    const box = screen.getByRole('textbox', { name: 'Your response and reasoning' })
    fireEvent.change(box, { target: { value: 'half formed' } })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1400)
    })
    expect(onAction).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(onAction).toHaveBeenCalledWith(
      PROBLEM.id,
      { action: 'save-draft', draft: 'half formed' },
      { silent: true },
    )
    expect(screen.getByText('Draft saved')).toBeTruthy()
  })
})
