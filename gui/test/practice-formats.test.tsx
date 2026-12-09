import type { PracticeProblem } from '@moko/agent-contract'
import { SidebarProvider } from '@moko/ui/components/sidebar'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import { PracticeFocus } from '../src/components/practice-focus'
import type { PracticeFocusProps } from '../src/components/practice-focus'
import { ShellSlotsProvider } from '../src/components/shell-slots'

const BASE = {
  id: '660e8400-e29b-41d4-a716-446655440010',
  chatId: '550e8400-e29b-41d4-a716-446655440000',
  statement: 'Read n and print 2n.',
  draft: '',
  status: 'active' as const,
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

afterEach(() => cleanup())

function Harness(props: PracticeFocusProps) {
  const [header, setHeader] = useState<HTMLElement | undefined>(undefined)
  return (
    <SidebarProvider>
      <ShellSlotsProvider elements={{ header }}>
        <div ref={(node) => setHeader(node ?? undefined)} />
        <PracticeFocus {...props} />
      </ShellSlotsProvider>
    </SidebarProvider>
  )
}

function renderProblem(problem: PracticeProblem) {
  const onAction = vi.fn(async () => undefined)
  render(
    <Harness
      problem={problem}
      busy={false}
      onStart={vi.fn()}
      onAction={onAction}
      onBack={vi.fn()}
    />,
  )
  return onAction
}

describe('Problem formats (#163)', () => {
  it('reorders Parsons lines by keyboard and submits the assembled source', () => {
    const onAction = renderProblem({
      ...BASE,
      format: { kind: 'parsons', lines: ['print(n * 2)', 'n = int(input())'] },
    })
    const second = screen.getByRole('button', { name: /^Line 2 of 2/u })
    fireEvent.keyDown(second, { key: 'ArrowUp', altKey: true })
    expect(screen.getByText('Line moved to position 1 of 2.')).toBeTruthy()
    expect(document.activeElement?.textContent).toBe('n = int(input())')
    fireEvent.click(screen.getByRole('button', { name: /Submit response/u }))
    expect(onAction).toHaveBeenCalledWith(BASE.id, {
      action: 'submit',
      response: 'n = int(input())\nprint(n * 2)',
    })
  })

  it('moves Parsons lines with buttons', () => {
    renderProblem({ ...BASE, format: { kind: 'parsons', lines: ['b', 'a'] } })
    fireEvent.click(screen.getByRole('button', { name: 'Move line 1 down' }))
    expect(screen.getByRole('button', { name: /^Line 1 of 2: a/u })).toBeTruthy()
  })

  it('fills completion blanks into the skeleton', () => {
    const onAction = renderProblem({
      ...BASE,
      format: { kind: 'completion', skeleton: 'n = int(input())\nprint(n * ___)' },
    })
    fireEvent.change(screen.getByLabelText('Blank 1 of 1'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: /Submit response/u }))
    expect(onAction).toHaveBeenCalledWith(BASE.id, {
      action: 'submit',
      response: 'n = int(input())\nprint(n * 2)',
    })
  })

  it('shows the worked example beside a blank response', () => {
    renderProblem({
      ...BASE,
      format: {
        kind: 'worked_example',
        example: { statement: 'Read n and print 3n.', solution: 'print(int(input()) * 3)' },
      },
    })
    expect(screen.getByRole('region', { name: 'Worked example' })).toBeTruthy()
    expect(screen.getByText('print(int(input()) * 3)')).toBeTruthy()
    expect(screen.getByLabelText('Your response and reasoning')).toBeTruthy()
  })
})
