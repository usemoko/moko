import { Button } from '@moko/ui/components/button'
import { ChevronRight, MessageSquare, Target } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

import { riseItem, stagger } from '../../lib/motion'
import type { Suggestion } from '../home/suggestions'

function useOverflowEnd(ref: RefObject<HTMLElement | null>) {
  const [more, setMore] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const update = (): void =>
      setMore(element.scrollLeft + element.clientWidth < element.scrollWidth - 1)
    update()
    element.addEventListener('scroll', update, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
    observer?.observe(element)
    return () => {
      element.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [ref])
  return more
}

export function SuggestionPills({
  suggestions,
  onPick,
}: {
  suggestions: Suggestion[]
  onPick: (prompt: string) => void
}) {
  const row = useRef<HTMLUListElement>(null)
  const more = useOverflowEnd(row)
  return (
    <div className="relative">
      <motion.ul
        ref={row}
        aria-label="Suggested prompts"
        className="flex gap-2 overflow-x-auto scroll-smooth [scrollbar-width:none] data-[more=true]:[mask-image:linear-gradient(to_right,black_80%,transparent)] [&::-webkit-scrollbar]:hidden"
        data-more={more}
        variants={stagger}
        initial="hidden"
        animate="shown"
      >
        {suggestions.map((suggestion) => (
          <motion.li key={suggestion.prompt} variants={riseItem} className="shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full bg-card font-normal text-muted-foreground hover:text-foreground dark:bg-card"
              onClick={() => onPick(suggestion.prompt)}
            >
              {suggestion.kind === 'goal' ? (
                <Target strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <MessageSquare strokeWidth={1.5} aria-hidden="true" />
              )}
              {suggestion.prompt}
            </Button>
          </motion.li>
        ))}
      </motion.ul>
      {more ? (
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          aria-label="More suggestions"
          className="absolute top-1/2 right-0 -translate-y-1/2 rounded-full"
          onClick={() => {
            const element = row.current
            if (element) element.scrollBy({ left: element.clientWidth * 0.7 })
          }}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      ) : undefined}
    </div>
  )
}
