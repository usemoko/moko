import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it } from 'vite-plus/test'

import { Composer } from '../src/components/composer'

afterEach(cleanup)

function ChatComposer({
  initial = '',
  disabled = false,
}: {
  initial?: string
  disabled?: boolean
}) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <button type="button">Copy</button>
      <input aria-label="Rename chat" />
      <div role="dialog" aria-label="Palette">
        <button type="button">Run</button>
      </div>
      <Composer
        value={value}
        onChange={setValue}
        onSubmit={() => {}}
        disabledReason={disabled ? 'Connect an account to start chatting' : undefined}
        typeToFocus
      />
    </>
  )
}

function message() {
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' })
}

it('moves a printable key typed outside any field into the composer', () => {
  render(<ChatComposer initial="Explain" />)
  act(() => document.body.focus())

  fireEvent.keyDown(document.body, { key: '?' })

  expect(document.activeElement).toBe(message())
  expect(message().value).toBe('Explain?')
  expect(message().selectionStart).toBe('Explain?'.length)
})

it('takes printable keys from a focused button but leaves Space to activate it', () => {
  render(<ChatComposer />)
  const copy = screen.getByRole('button', { name: 'Copy' })
  act(() => copy.focus())

  fireEvent.keyDown(copy, { key: ' ' })
  expect(document.activeElement).toBe(copy)

  fireEvent.keyDown(copy, { key: 'w' })
  expect(document.activeElement).toBe(message())
  expect(message().value).toBe('w')
})

it('leaves shortcuts, navigation, other fields, dialogs and IME composition alone', () => {
  render(<ChatComposer />)
  const body = document.body
  const rename = screen.getByRole('textbox', { name: 'Rename chat' })
  const run = screen.getByRole('button', { name: 'Run' })
  const ignored: [HTMLElement, Record<string, unknown>][] = [
    [body, { key: 'k', metaKey: true }],
    [body, { key: 'k', ctrlKey: true }],
    [body, { key: 'å', altKey: true }],
    [body, { key: 'Escape' }],
    [body, { key: 'Tab' }],
    [body, { key: 'ArrowDown' }],
    [body, { key: 'Enter' }],
    [body, { key: 'Process', keyCode: 229 }],
    [body, { key: 'a', isComposing: true }],
    [rename, { key: 'a' }],
    [run, { key: 'a' }],
  ]
  for (const [target, init] of ignored) {
    act(() => target.focus())
    fireEvent.keyDown(target, init)
    expect(document.activeElement).not.toBe(message())
  }
  expect(message().value).toBe('')
})

it('does not take focus while the composer is disabled', () => {
  render(<ChatComposer disabled />)
  act(() => document.body.focus())

  fireEvent.keyDown(document.body, { key: 'a' })

  expect(document.activeElement).toBe(document.body)
  expect(message().value).toBe('')
})
