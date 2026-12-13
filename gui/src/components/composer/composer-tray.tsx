import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'

import { transition } from '../../lib/motion'

const FILLET =
  'pointer-events-none absolute bottom-0 size-3 [--fillet:transparent_11px,var(--border)_11px,var(--border)_12px,var(--card)_12px]'

export function ComposerTray({
  open,
  name,
  label,
  children,
}: {
  open: boolean
  name: string
  label: string
  children: ReactNode
}) {
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.section
          key={name}
          aria-label={label}
          className="absolute inset-x-8 bottom-full"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={transition.panel}
        >
          <div className="flex flex-col gap-2 rounded-t-xl border border-b-0 bg-card p-2">
            {children}
          </div>
          <span
            aria-hidden="true"
            className={`${FILLET} -left-3 bg-[radial-gradient(circle_at_0_0,var(--fillet))]`}
          />
          <span
            aria-hidden="true"
            className={`${FILLET} -right-3 bg-[radial-gradient(circle_at_100%_0,var(--fillet))]`}
          />
        </motion.section>
      ) : undefined}
    </AnimatePresence>
  )
}
