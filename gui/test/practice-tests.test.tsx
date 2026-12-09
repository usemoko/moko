import type { PracticeProblem } from '@moko/agent-contract'
import type { PracticeTests } from '@moko/agent-contract/practice-tests'
import { SidebarProvider } from '@moko/ui/components/sidebar'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import { PracticeFocus } from '../src/components/practice-focus'
import type { PracticeFocusProps, PracticeTestControls } from '../src/components/practice-focus'
import { ShellSlotsProvider } from '../src/components/shell-slots'

const TESTS: PracticeTests = {
  language: 'python',
  validated: true,
  visible: [{ id: 't1', kind: 'correctness', stdin: '2', expectedStdout: '4' }],
  hiddenCount: 2,
}

const BASE = {
  id: '660e8400-e29b-41d4-a716-446655440010',
  chatId: '550e8400-e29b-41d4-a716-446655440000',
  statement: 'Read n and print 2n.',
  draft: '',
  tests: TESTS,
}

function submitted(tests: PracticeTests): PracticeProblem {
  return {
    ...BASE,
    status: 'submitted',
    tests,
    attempt: { id: 'a1', response: 'print(2)', classification: 'independent' },
  }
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

function controls(overrides: Partial<PracticeTestControls> = {}): PracticeTestControls {
  return {
    running: false,
    setupComplete: true,
    onRun: vi.fn(),
    onSetup: vi.fn(),
    onFeedback: vi.fn(),
    ...overrides,
  }
}

function renderProblem(problem: PracticeProblem, testRuns: PracticeTestControls) {
  render(
    <Harness
      problem={problem}
      busy={false}
      onStart={vi.fn()}
      onAction={vi.fn(async () => undefined)}
      onBack={vi.fn()}
      testRuns={testRuns}
    />,
  )
}

describe('Executable practice (#160)', () => {
  it('shows a code editor and the visible tests while active', () => {
    renderProblem({ ...BASE, status: 'active' }, controls())
    expect(screen.getByLabelText('Your Python program')).toBeTruthy()
    expect(screen.getByText('Example 1')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Submit and run tests/u })).toBeTruthy()
  })

  it('shows visible results and hidden pass counts after a run', () => {
    const testRuns = controls()
    renderProblem(
      submitted({
        ...TESTS,
        latestRun: {
          id: 'r1',
          attemptId: 'a1',
          startedAt: 1,
          status: 'completed',
          results: [
            { id: 't1', kind: 'correctness', hidden: false, passed: false },
            { id: 'h1', kind: 'correctness', hidden: true, passed: true },
            { id: 'h2', kind: 'correctness', hidden: true, passed: false },
          ],
        },
      }),
      testRuns,
    )
    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Hidden tests: 1 of 2 passed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Get feedback' }))
    expect(testRuns.onFeedback).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Re-run tests' }))
    expect(testRuns.onRun).toHaveBeenCalled()
  })

  it('prompts to finish setup when the run was unavailable', () => {
    const testRuns = controls({ setupComplete: false })
    renderProblem(
      submitted({
        ...TESTS,
        latestRun: { id: 'r1', attemptId: 'a1', startedAt: 1, status: 'unavailable', results: [] },
      }),
      testRuns,
    )
    expect(screen.getByText('Tests could not run')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open code execution setup' }))
    expect(testRuns.onSetup).toHaveBeenCalled()
  })
})
