import { useEffect } from 'react'
import type { RefObject } from 'react'

const ownsKeys = [
  'input',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]',
  '[role="combobox"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="listbox"]',
  '[cmdk-root]',
].join(', ')

const activatedBySpace = [
  'button',
  'a[href]',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
].join(', ')

function isPrintable(event: KeyboardEvent): boolean {
  if (event.isComposing || event.keyCode === 229) return false
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  return [...event.key].length === 1
}

function leftAlone(event: KeyboardEvent): boolean {
  const target = event.target instanceof Element ? event.target : undefined
  if (!target) return false
  if (target.closest(ownsKeys)) return true
  return event.key === ' ' && target.closest(activatedBySpace) !== null
}

export function useTypeToFocus(
  input: RefObject<HTMLTextAreaElement | null>,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      const box = input.current
      if (!box || box.disabled || event.defaultPrevented) return
      if (!isPrintable(event) || leftAlone(event)) return
      event.preventDefault()
      box.focus()
      const end = box.value.length
      box.setRangeText(event.key, end, end, 'end')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [input, enabled])
}
