import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { AttemptCard } from '../src/components/attempt-card'
import { CitationChip } from '../src/components/citation-chip'
import { ClaimRow } from '../src/components/claim-row'
import { ClassificationBadge } from '../src/components/classification-badge'
import { InlineError } from '../src/components/inline-error'
import { NextStepCard } from '../src/components/next-step-card'

afterEach(cleanup)

describe('learning patterns', () => {
  it('ClassificationBadge renders labels', () => {
    for (const [kind, label] of [
      ['independent', 'Independent'],
      ['assisted', 'Assisted'],
      ['uncertain', 'Uncertain'],
    ] as const) {
      render(<ClassificationBadge kind={kind} />)
      expect(screen.getByText(label)).toBeTruthy()
    }
  })

  it('InlineError retries', () => {
    const onRetry = vi.fn()
    const { rerender } = render(<InlineError message="Boom" onRetry={onRetry} />)
    expect(screen.getByText('Boom')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledOnce()
    rerender(<InlineError message="Boom" />)
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  it('CitationChip label and open', () => {
    const onOpen = vi.fn()
    const { rerender } = render(<CitationChip name="Notes" />)
    expect(screen.getByText('Notes')).toBeTruthy()
    rerender(<CitationChip name="Notes" page={3} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: 'Notes · p. 3' }))
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('NextStepCard action', () => {
    const onAction = vi.fn()
    const { rerender } = render(<NextStepCard text="Do it" actionLabel="Go" onAction={onAction} />)
    fireEvent.click(screen.getByRole('button', { name: 'Go' }))
    expect(onAction).toHaveBeenCalledOnce()
    rerender(<NextStepCard text="Do it" onAction={onAction} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('AttemptCard details and open', () => {
    const onOpen = vi.fn()
    render(
      <AttemptCard
        statement={'First line\nSecond'}
        classification="assisted"
        originProjectLabel="Bio"
        correctionCount={1}
        onOpen={onOpen}
      />,
    )
    expect(screen.getByText('From Bio')).toBeTruthy()
    expect(screen.getByText('1 correction')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Inspect attempt: First line' }))
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('ClaimRow toggles, shows children, discusses', () => {
    const onToggle = vi.fn()
    const onDiscuss = vi.fn()
    const { rerender } = render(
      <ul>
        <ClaimRow
          text="C"
          kind="uncertain"
          attemptCount={2}
          expanded={false}
          onToggle={onToggle}
          onDiscuss={onDiscuss}
        >
          <span>child</span>
        </ClaimRow>
      </ul>,
    )
    const toggle = screen.getByRole('button', { name: '2 attempts' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('child')).toBeNull()
    fireEvent.click(toggle)
    expect(onToggle).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Discuss claim' }))
    expect(onDiscuss).toHaveBeenCalledOnce()
    rerender(
      <ul>
        <ClaimRow text="C" kind="uncertain" attemptCount={1} expanded onToggle={onToggle}>
          <span>child</span>
        </ClaimRow>
      </ul>,
    )
    expect(screen.getByText('child')).toBeTruthy()
    expect(screen.getByRole('button', { name: '1 attempt' }).getAttribute('aria-expanded')).toBe(
      'true',
    )
  })
})
