import { NEVER_FINISHES } from '@moko/agent-contract/prediction-checks'
import type { PredictionCheck as Check } from '@moko/agent-contract/prediction-checks'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { PredictionCheck } from '../src/components/chat/prediction-check'
import type { PredictionCheckControls } from '../src/components/chat/use-prediction-check'

const OPEN: Check = {
  id: 1,
  question: 'What does this print?',
  language: 'python',
  code: 'print(1 + 1)',
  outcome: 'pending',
}

function controls(check: Check, overrides: Partial<PredictionCheckControls> = {}) {
  return {
    check,
    setupComplete: true,
    running: false,
    error: undefined,
    onPredict: vi.fn(),
    onRerun: vi.fn(),
    ...overrides,
  }
}

afterEach(() => cleanup())

describe('PredictionCheck', () => {
  it('locks in the typed prediction', () => {
    const c = controls(OPEN)
    render(<PredictionCheck controls={c} onSetup={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Predicted output'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lock in and run' }))
    expect(c.onPredict).toHaveBeenCalledWith('2')
    expect(screen.queryByText('Actual output')).toBeNull()
  })

  it('compares the prediction with the actual output', () => {
    const run = { status: 'completed' as const, output: '2\n', exitCode: 0, ranAt: 1 }
    render(
      <PredictionCheck
        controls={controls({ ...OPEN, outcome: 'missed', prediction: '11', run })}
        onSetup={vi.fn()}
      />,
    )
    expect(screen.getByText('Different from your prediction')).toBeTruthy()
    expect(screen.getByText('Actual output')).toBeTruthy()
  })

  it('offers never-finishes as a prediction and shows a stopped run', () => {
    const c = controls(OPEN)
    render(<PredictionCheck controls={c} onSetup={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: NEVER_FINISHES }))
    expect(c.onPredict).toHaveBeenCalledWith(NEVER_FINISHES)
    cleanup()
    const run = { status: 'timed_out' as const, output: '', exitCode: null, ranAt: 1 }
    render(
      <PredictionCheck
        controls={controls({ ...OPEN, outcome: 'answered', prediction: NEVER_FINISHES, run })}
        onSetup={vi.fn()}
      />,
    )
    expect(screen.getByText('Matched')).toBeTruthy()
    expect(screen.getByText(/still running after 5 seconds/u)).toBeTruthy()
  })

  it('shows the setup prompt when the snippet could not run', () => {
    const onSetup = vi.fn()
    const run = { status: 'unavailable' as const, output: '', exitCode: null, ranAt: 1 }
    render(
      <PredictionCheck
        controls={controls({ ...OPEN, prediction: '2', run }, { setupComplete: false })}
        onSetup={onSetup}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Open code execution setup' }))
    expect(onSetup).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Run again' })).toBeTruthy()
  })
})
