import { Button } from '@moko/ui/components/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@moko/ui/components/sheet'
import { X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { transition } from '../lib/motion'

export interface ContextPanelProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  heading?: ReactNode
  actions?: ReactNode
  width?: string
}

const NARROW_QUERY = '(max-width: 1100px)'

function useNarrowViewport() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches)

  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY)
    const update = () => setNarrow(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  return narrow
}

export function ContextPanel({
  open,
  title,
  onClose,
  children,
  heading,
  actions,
  width = '20rem',
}: ContextPanelProps) {
  const narrow = useNarrowViewport()
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      returnTo?.focus()
    }
  }, [open])

  if (narrow) {
    return (
      <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle className="text-heading">{heading ?? title}</SheetTitle>
            {actions === undefined ? undefined : (
              <div className="flex flex-wrap items-center gap-1">{actions}</div>
            )}
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.aside
          key="context-panel"
          aria-label={title}
          className="shrink-0 overflow-hidden bg-sidebar text-sidebar-foreground"
          initial={{ width: 0, opacity: 0 }}
          animate={{ width, opacity: 1 }}
          exit={{ width: 0, opacity: 0 }}
          transition={transition.panel}
        >
          <div className="flex h-full flex-col py-2 pr-2" style={{ width }}>
            <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-2">
              <h2 className="min-w-0 truncate text-heading">{heading ?? title}</h2>
              {actions === undefined ? undefined : (
                <div className="ms-auto flex shrink-0 items-center gap-1">{actions}</div>
              )}
              <Button variant="ghost" size="icon-sm" aria-label="Close panel" onClick={onClose}>
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">{children}</div>
          </div>
        </motion.aside>
      ) : undefined}
    </AnimatePresence>
  )
}
