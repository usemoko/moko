import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { FocusEvent, KeyboardEvent, RefObject } from 'react'

import type { ComposerSuggestion } from './composer-suggestions'
import { searchText, triggerAt } from './mention-text'
import type { ComposerTrigger } from './mention-text'
import { optionId } from './suggestion-list'

const firstSuggestion = { index: 0, reveal: false }

interface SuggestionOptions {
  value: string
  enabled: boolean
  items: Partial<Record<ComposerTrigger, ComposerSuggestion[]>>
  onChange: (value: string) => void
  onSubmit: () => void
  onStop?: () => void
  onSource: (id: string) => void
}

export function useSuggestions({
  value,
  enabled,
  items,
  onChange,
  onSubmit,
  onStop,
  onSource,
}: SuggestionOptions) {
  const id = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const detailsButton = useRef<HTMLButtonElement>(null)
  const pendingCaret = useRef<number | undefined>(undefined)
  const [focused, setFocused] = useState(false)
  const [selection, setSelection] = useState({ start: 0, end: 0 })
  const [dismissed, setDismissed] = useState('')
  const [highlight, setHighlight] = useState(firstSuggestion)
  const trigger = enabled && focused ? triggerAt(value, selection.start, selection.end) : undefined
  const key = trigger ? `${value}:${selection.start}` : ''
  const menu = trigger && key !== dismissed && items[trigger.kind] ? trigger : undefined
  const query = searchText(menu?.query ?? '')
  const matches = menu
    ? (items[menu.kind] ?? []).filter((item) => searchText(item.name).includes(query))
    : []
  const index = Math.min(highlight.index, matches.length - 1)
  const active = matches[index]

  useLayoutEffect(() => {
    const caret = pendingCaret.current
    if (caret === undefined) return
    pendingCaret.current = undefined
    input.current?.setSelectionRange(caret, caret)
  }, [value])

  const updateSelection = (element: HTMLTextAreaElement): void => {
    const { selectionStart: start, selectionEnd: end } = element
    if (start !== selection.start || end !== selection.end) {
      setSelection({ start, end })
      setHighlight(firstSuggestion)
    }
  }

  const updateValue = (element: HTMLTextAreaElement): void => {
    onChange(element.value)
    updateSelection(element)
    setDismissed('')
    setHighlight(firstSuggestion)
  }

  const choose = (item: ComposerSuggestion): void => {
    if (!menu) return
    const before = value.slice(0, menu.from)
    const after = value.slice(menu.to)
    const prefix = item.kind === 'skill' ? `${before}${item.prompt}` : before
    const tail =
      item.kind === 'skill'
        ? /^\s/u.test(after)
          ? after
          : ` ${after}`
        : after.replace(/^[ \t]/u, '')
    const caret = prefix.length + (item.kind === 'skill' ? 1 : 0)
    pendingCaret.current = caret
    setSelection({ start: caret, end: caret })
    setHighlight(firstSuggestion)
    onChange(prefix + tail)
    input.current?.focus()
    if (item.kind === 'command') item.run()
    if (item.kind === 'source') onSource(item.id)
  }

  const blur = (event: FocusEvent<HTMLElement>): void => {
    if (
      !form.current?.contains(event.relatedTarget) &&
      !dock.current?.contains(event.relatedTarget)
    ) {
      setFocused(false)
    }
  }

  const dismiss = (): void => {
    setDismissed(key)
    input.current?.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      if (menu) dismiss()
      else onStop?.()
      return
    }
    if (active && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setHighlight({ index: (index + step + matches.length) % matches.length, reveal: true })
      return
    }
    if (active && event.key === 'Tab' && !event.shiftKey && detailsButton.current) {
      event.preventDefault()
      detailsButton.current.focus()
      return
    }
    if (event.key !== 'Enter' || event.shiftKey) return
    event.preventDefault()
    if (active) choose(active)
    else if (menu) dismiss()
    else onSubmit()
  }

  return {
    id,
    dock,
    form,
    input,
    detailsButton,
    menu,
    index,
    matches,
    reveal: highlight.reveal,
    option: active ? optionId(id, index) : undefined,
    key: `${menu?.kind}:${menu?.from}:${query}`,
    choose,
    blur,
    dismiss,
    updateSelection,
    updateValue,
    handleKeyDown,
    focus: () => setFocused(true),
    onHighlight: (next: number) => setHighlight({ index: next, reveal: false }),
  }
}

export function useDockHeight(wrapper: RefObject<HTMLDivElement | null>, open: boolean): void {
  useLayoutEffect(() => {
    const element = wrapper.current
    if (!open || !element) return

    const viewport = window.visualViewport
    const refresh = (): void => {
      const { top } = element.getBoundingClientRect()
      const height = Math.max(0, top - (viewport?.offsetTop ?? 0) - 8)
      element.style.setProperty('--composer-dock-height', `${height}px`)
    }
    refresh()

    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(refresh)
    observer?.observe(element)
    if (element.parentElement) observer?.observe(element.parentElement)
    window.addEventListener('resize', refresh)
    viewport?.addEventListener('resize', refresh)
    viewport?.addEventListener('scroll', refresh)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', refresh)
      viewport?.removeEventListener('resize', refresh)
      viewport?.removeEventListener('scroll', refresh)
    }
  }, [open, wrapper])
}
