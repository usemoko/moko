import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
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

function startReadingFile() {
  const reading = Promise.withResolvers<string>()
  const onChange = vi.fn()
  const file = Object.assign(new File(['Notes'], 'notes.md'), { text: () => reading.promise })
  const { container } = render(
    <Composer value="Draft" onChange={onChange} onSubmit={() => {}} textFiles />,
  )
  const input = container.querySelector('input[type="file"]')!
  fireEvent.change(input, { target: { files: [file] } })
  return { reading, onChange }
}

it('communicates file loading while Send is blocked', async () => {
  const { reading, onChange } = startReadingFile()
  const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Send' })
  const busy = screen.getByRole('button', { name: 'Reading text files…', busy: true })
  expect(busy.querySelector('[data-slot="spinner"]')).toBeTruthy()
  expect(send.disabled).toBe(true)

  await act(async () => {
    reading.resolve('Notes')
    await reading.promise
  })
  expect(onChange).toHaveBeenCalledExactlyOnceWith('Draft\n\nFile: notes.md\nNotes')
  expect(screen.getByRole('button', { name: 'Insert text from files', busy: false })).toBeTruthy()
  expect(send.disabled).toBe(false)
})
