import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { FocusRecap } from '../src/components/focus-recap'
import { returnRequest } from '../src/components/focus/return-offers'
import { ATTEMPT_ID, baseRecap, CHAT_A, installFocusFetch } from './focus-recap-helpers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const OFFER = { tag: 'recursion', attemptIds: [ATTEMPT_ID] }

describe('Focus recap return offers', () => {
  it('offers a fresh problem on a Sticking point and lets the learner start it', async () => {
    installFocusFetch({ byChat: new Map([[CHAT_A, baseRecap(CHAT_A, { returnOffers: [OFFER] })]]) })
    const onReturn = vi.fn()
    render(<FocusRecap chatId={CHAT_A} onReturn={onReturn} />)

    const section = await screen.findByRole('region', { name: 'Return offers' })
    expect(within(section).getByText('recursion')).toBeTruthy()
    expect(section.textContent).not.toMatch(/due|review|schedule|mastered|%/iu)

    fireEvent.click(within(section).getByRole('button', { name: 'Try a fresh problem' }))
    expect(onReturn).toHaveBeenCalledWith('recursion')
  })

  it('shows nothing when there are no offers', async () => {
    installFocusFetch({ byChat: new Map([[CHAT_A, baseRecap(CHAT_A)]]) })
    render(<FocusRecap chatId={CHAT_A} onReturn={vi.fn()} />)
    await screen.findByText(/You differentiated a polynomial/u)
    expect(screen.queryByRole('region', { name: 'Return offers' })).toBeNull()
  })

  it('phrases the request in the learner voice, naming the tag', () => {
    expect(returnRequest('recursion')).toContain('recursion')
  })
})
