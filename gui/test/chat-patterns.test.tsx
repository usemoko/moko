import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { Composer } from '../src/components/composer'
import { DecisionCard } from '../src/components/decision-card'
import { groundingDecisionCopy } from '../src/components/grounding-rows'
import { ModelChip } from '../src/components/model-chip'
import { setActiveSelection } from '../src/lib/agent-auth/selection'
import { setAgentAuthState } from '../src/lib/agent-auth/state'

vi.mock('../src/lib/agent-auth/selection', () => ({ setActiveSelection: vi.fn(async () => {}) }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('Composer', () => {
  it('submits trimmed text on Enter and not on Shift+Enter', () => {
    const onSubmit = vi.fn()
    render(<Composer value="  hi  " onChange={() => {}} onSubmit={onSubmit} />)
    const box = screen.getByLabelText('Message')
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(onSubmit).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledWith('hi')
  })

  it('disables Send when empty', () => {
    render(<Composer value="  " onChange={() => {}} onSubmit={() => {}} />)
    expect(screen.getByLabelText('Send')).toHaveProperty('disabled', true)
  })

  it('shows disabledReason as a status and disables the textarea', () => {
    render(<Composer value="" onChange={() => {}} onSubmit={() => {}} disabledReason="Sign in" />)
    const box = screen.getByLabelText('Message') as HTMLTextAreaElement
    expect(screen.getByRole('status').textContent).toBe('Sign in')
    expect(box.placeholder).toBe('Ask anything…')
    expect(box.disabled).toBe(true)
  })

  it('shows Stop while streaming and Escape stops', () => {
    const onStop = vi.fn()
    render(<Composer value="x" onChange={() => {}} onSubmit={() => {}} streaming onStop={onStop} />)
    fireEvent.click(screen.getByLabelText('Stop'))
    const box = screen.getByRole('textbox', { name: 'Message', description: /Escape to stop/u })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(onStop).toHaveBeenCalledTimes(2)
  })

  it('removes the attachment', () => {
    const onRemove = vi.fn()
    render(
      <Composer
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        attachment={{ label: 'Selection', text: 'quoted', onRemove }}
      />,
    )
    fireEvent.click(screen.getByLabelText('Remove attachment'))
    expect(onRemove).toHaveBeenCalled()
  })
})

describe('DecisionCard', () => {
  it('focuses the title and calls handlers', () => {
    const primary = vi.fn()
    const secondary = vi.fn()
    render(
      <DecisionCard
        title="Allow?"
        primary={{ label: 'Allow', onClick: primary }}
        secondary={{ label: 'Not now', onClick: secondary }}
      />,
    )
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Allow?' }))
    fireEvent.click(screen.getByText('Allow', { selector: 'button' }))
    fireEvent.click(screen.getByText('Not now'))
    expect(primary).toHaveBeenCalled()
    expect(secondary).toHaveBeenCalled()
  })

  it('renders disabledReason and disables primary', () => {
    render(
      <DecisionCard
        title="T"
        primary={{ label: 'Go', onClick: () => {}, disabled: true, disabledReason: 'Nope' }}
      />,
    )
    expect(screen.getByText('Nope')).toBeTruthy()
    expect(screen.getByText('Go')).toHaveProperty('disabled', true)
  })
})

describe('groundingDecisionCopy', () => {
  const base = {
    projectId: '550e8400-e29b-41d4-a716-446655440000',
    provider: 'anthropic',
    account: 'a',
    recipient: 'Claude',
    trainingNote: 'Not used for training',
  }

  it('covers source excerpts', () => {
    const copy = groundingDecisionCopy({ ...base, dataKind: 'source-excerpts' } as never)
    expect(copy.title).toBe('Use your Project sources with Claude?')
    expect(copy.rows).toEqual([
      { label: "What's sent", value: 'Short excerpts from your Project sources' },
      { label: 'Sent to', value: 'Claude' },
      { label: 'Training', value: 'Not used for training' },
    ])
  })

  it('covers reused attempts', () => {
    const copy = groundingDecisionCopy({
      ...base,
      dataKind: 'reused-attempts',
      originProjects: ['A', 'B'],
    } as never)
    expect(copy.title).toBe('Include your attempts from A and B?')
    expect(copy.rows[0]?.value).toContain('Relevant problems')
  })
})

describe('ModelChip', () => {
  it('shows the current model and selects another', async () => {
    const spy = vi.mocked(setActiveSelection)
    setAgentAuthState({
      status: 'logged-in',
      reLogin: [],
      accounts: [{ provider: 'anthropic', type: 'oauth', key: 'acct-1', email: 'a@example.com' }],
      selection: { provider: 'anthropic', account: 'acct-1', model: 'm1' },
      models: [
        {
          provider: 'anthropic',
          models: [
            { id: 'm1', name: 'Model One' },
            { id: 'm2', name: 'Model Two' },
          ],
        },
      ],
    })
    render(<ModelChip />)
    fireEvent.click(screen.getByLabelText('Model: Model One'))
    const option = await screen.findByRole('menuitemradio', { name: /Model Two/u })
    expect(option.dataset.slot).toBe('button')
    fireEvent.click(option)
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith({ provider: 'anthropic', account: 'acct-1', model: 'm2' }),
    )
  })

  it('renders nothing when logged out', () => {
    const { container } = render(<ModelChip />)
    expect(container.innerHTML).toBe('')
  })
})
