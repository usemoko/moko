import { Button } from '@moko/ui/components/button'
import { useLayoutEffect, useRef, useState } from 'react'

import { ComposerName } from './composer-name'
import type { ComposerSuggestion } from './composer-suggestions'

const rowHeight = 36
const overscan = 3
const windowSize = 15

export const optionId = (listId: string, index: number): string => `${listId}-${index}`

interface SuggestionListProps {
  id: string
  label: string
  items: ComposerSuggestion[]
  index: number
  reveal: boolean
  onHighlight: (index: number) => void
  onChoose: (item: ComposerSuggestion) => void
  status?: { message: string; retry?: () => void }
}

export function SuggestionList({
  id,
  label,
  items,
  index,
  reveal,
  onHighlight,
  onChoose,
  status,
}: SuggestionListProps) {
  const [scrollTop, setScrollTop] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const active = items[index]
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
  const end = Math.min(items.length, first + windowSize)
  const visible = Array.from({ length: end - first }, (_, offset) => first + offset)
  if (active && index < first) visible.unshift(index)
  if (active && index >= end) visible.push(index)

  useLayoutEffect(() => {
    const element = list.current
    if (!element || index < 0 || !reveal) return
    const top = index * rowHeight
    if (top < element.scrollTop) element.scrollTop = top
    if (top + rowHeight > element.scrollTop + element.clientHeight) {
      element.scrollTop = top + rowHeight - element.clientHeight
    }
    setScrollTop(element.scrollTop)
  }, [index, reveal])

  return (
    <>
      <div
        ref={list}
        id={id}
        className="composer-suggestion-list"
        role="listbox"
        aria-label={label}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        <div className="relative mx-1.5" style={{ height: items.length * rowHeight }}>
          {visible.map((itemIndex) => {
            const item = items[itemIndex]!
            return (
              <Button
                key={item.id}
                id={optionId(id, itemIndex)}
                type="button"
                role="option"
                variant="ghost"
                size="sm"
                tabIndex={-1}
                aria-label={`${item.name} ${item.description}`}
                aria-selected={index === itemIndex}
                aria-setsize={items.length}
                aria-posinset={itemIndex + 1}
                className="composer-suggestion-option justify-start font-normal"
                style={{ top: itemIndex * rowHeight, height: rowHeight }}
                onPointerMove={(event) => {
                  if (index !== itemIndex && event.pointerType !== 'touch') {
                    onHighlight(itemIndex)
                  }
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onChoose(item)}
              >
                <ComposerName name={item.name} />
                <span className="min-w-0 flex-[1_1_25%] truncate text-muted-foreground">
                  {item.description}
                </span>
              </Button>
            )
          })}
        </div>
      </div>
      {active ? undefined : (
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <p className="text-meta" role="status">
            {status?.message ??
              `No matching ${label === 'Project sources' ? label : label.toLowerCase()}.`}
          </p>
          {status?.retry && (
            <Button type="button" variant="ghost" size="xs" onClick={status.retry}>
              Retry
            </Button>
          )}
        </div>
      )}
    </>
  )
}
