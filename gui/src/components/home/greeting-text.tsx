import { AnimatePresence, motion } from 'motion/react'

import { fadeSwap } from '../../lib/motion'

export function GreetingText({ text }: { text: string }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.p key={text} className="text-display text-balance" {...fadeSwap}>
        {text}
      </motion.p>
    </AnimatePresence>
  )
}
