import { LayoutGroup, MotionConfig, motion } from 'motion/react'
import type { HTMLMotionProps, Transition, Variants } from 'motion/react'
import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'

import { PRERENDERED_ATTRIBUTE } from './boot-markers'

export const ease = {
  out: [0.23, 1, 0.32, 1],
  inOut: [0.77, 0, 0.175, 1],
  drawer: [0.32, 0.72, 0, 1],
} as const

export const transition = {
  fast: { duration: 0.15, ease: ease.out },
  base: { duration: 0.2, ease: ease.out },
  move: { duration: 0.24, ease: ease.inOut },
  panel: { duration: 0.24, ease: ease.drawer },
} satisfies Record<string, Transition>

export function AppMotion({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={transition.base}>
      {children}
    </MotionConfig>
  )
}

export const stagger: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.07 } },
}

export const riseItem: Variants = {
  hidden: { opacity: 0, y: 8 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.3, ease: ease.out } },
}

export function Stagger(props: HTMLMotionProps<'div'>) {
  const [initial] = useState(() =>
    document.documentElement.hasAttribute(PRERENDERED_ATTRIBUTE) ? false : 'hidden',
  )
  return <motion.div variants={stagger} initial={initial} animate="shown" {...props} />
}

export function Rise(props: HTMLMotionProps<'div'>) {
  return <motion.div variants={riseItem} {...props} />
}

export const listItemMotion = {
  layout: 'position',
  initial: { opacity: 0, y: -4 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, transition: transition.fast },
  transition: transition.base,
} as const

const ListOrderContext = createContext<string | undefined>(undefined)

export function ListLayout({ order, children }: { order: string; children: ReactNode }) {
  return (
    <LayoutGroup>
      <ListOrderContext.Provider value={order}>{children}</ListOrderContext.Provider>
    </LayoutGroup>
  )
}

export function useListOrder(): string | undefined {
  return useContext(ListOrderContext)
}

export function listOrder(...lists: { id: string }[][]): string {
  return lists.map((list) => list.map((item) => item.id).join(' ')).join('|')
}

export const fadeSwap = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: transition.base,
} as const
