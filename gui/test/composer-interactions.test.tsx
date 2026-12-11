import type { ChatAttachmentUpload } from '@moko/agent-contract'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vite-plus/test'

import { Composer } from '../src/components/composer'

afterEach(cleanup)

function renderFocusedDraft(value: string, onSubmit: (text: string) => void) {
  render(<Composer value={value} onChange={() => {}} onSubmit={onSubmit} />)
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' })
  act(() => box.focus())
  box.setSelectionRange(value.length, value.length)
  fireEvent.select(box)
  return box
}

it('dismisses empty suggestions before Enter can send', () => {
  const onSubmit = vi.fn()
  const value = 'Help me with $no-such-skill'
  const box = renderFocusedDraft(value, onSubmit)
  expect(screen.getByText('No matching study skills.')).toBeTruthy()

  fireEvent.keyDown(box, { key: 'Enter' })
  expect(screen.queryByRole('listbox', { name: 'Study skills' })).toBeNull()
  expect(onSubmit).not.toHaveBeenCalled()
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith(value)
})

function AttachingComposer({ onSubmit }: { onSubmit: (text: string) => void }) {
  const [items, change] = useState<ChatAttachmentUpload[]>([])
  return <Composer value="" onChange={() => {}} onSubmit={onSubmit} files={{ items, change }} />
}

it('blocks Send while a file is read, then sends the attachment without text', async () => {
  const reading = Promise.withResolvers<string>()
  const onSubmit = vi.fn()
  render(<AttachingComposer onSubmit={onSubmit} />)
  const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Send' })
  expect(send.disabled).toBe(true)

  fireEvent.click(screen.getByRole('button', { name: 'Attach files' }))
  const file = Object.assign(new File(['Notes'], 'notes.md', { type: 'text/markdown' }), {
    text: () => reading.promise,
  })
  fireEvent.change(await screen.findByLabelText('Choose files'), { target: { files: [file] } })
  expect(send.disabled).toBe(true)

  await act(async () => {
    reading.resolve('Notes')
    await reading.promise
  })
  const attached = screen.getByRole('list', { name: 'Attached files' })
  expect(within(attached).getByText('notes.md')).toBeTruthy()
  expect(send.disabled).toBe(false)
  fireEvent.click(send)
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith('')
})
