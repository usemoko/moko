import { useEffect } from 'react'

import type { VariantKey } from './prototype-model'
import { VARIANTS } from './prototype-options'

function shouldIgnoreKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
    return true
  }
  const { target } = event
  return (
    target instanceof HTMLElement &&
    (target.matches('input, textarea, select') || target.isContentEditable)
  )
}

function keyDirection(key: string) {
  if (key === 'ArrowRight' || key === 'ArrowDown') {
    return 1
  }
  if (key === 'ArrowLeft' || key === 'ArrowUp') {
    return -1
  }
  return 0
}

function toggleForKey(event: KeyboardEvent, togglePicker: () => void) {
  if (event.key.toLowerCase() !== 'h') {
    return false
  }
  event.preventDefault()
  togglePicker()
  return true
}

function cycleVariant(
  variant: VariantKey,
  direction: number,
  selectVariant: (variant: VariantKey) => void,
) {
  const index = VARIANTS.findIndex((candidate) => candidate.id === variant)
  const next = (index + direction + VARIANTS.length) % VARIANTS.length
  const nextVariant = VARIANTS[next]
  if (nextVariant) {
    selectVariant(nextVariant.id)
  }
}

interface KeyboardContext {
  variant: VariantKey
  selectVariant: (variant: VariantKey) => void
  togglePicker: () => void
}

function handleKey(event: KeyboardEvent, context: KeyboardContext) {
  const { variant, selectVariant, togglePicker } = context
  if (shouldIgnoreKey(event)) {
    return
  }
  if (toggleForKey(event, togglePicker)) {
    return
  }
  const direction = keyDirection(event.key)
  if (direction === 0) {
    return
  }
  event.preventDefault()
  cycleVariant(variant, direction, selectVariant)
}

function useVariantKeyboard(
  variant: VariantKey,
  selectVariant: (variant: VariantKey) => void,
  togglePicker: () => void,
) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) =>
      handleKey(event, { variant, selectVariant, togglePicker })
    globalThis.addEventListener('keydown', onKeyDown)
    return () => globalThis.removeEventListener('keydown', onKeyDown)
  }, [selectVariant, togglePicker, variant])
}

export { useVariantKeyboard }
