import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { transition } from '../../lib/motion'
import { Rise, Stagger } from '../../lib/motion'
import { useWorkspace } from '../../lib/workspace'
import { AsciiField } from '../home/ascii-field'
import { AsciiMark } from '../home/ascii-mark'
import { pickGreeting } from '../home/greeting'
import { GreetingText } from '../home/greeting-text'

export function EmptyChatBackdrop({ shown }: { shown: boolean }) {
  return (
    <AnimatePresence>
      {shown ? (
        <motion.div
          key="backdrop"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10"
          initial={false}
          exit={{ opacity: 0, transition: { duration: 0.6, ease: transition.base.ease } }}
        >
          <AsciiField />
        </motion.div>
      ) : undefined}
    </AnimatePresence>
  )
}

export function EmptyChatGreeting() {
  const { chats } = useWorkspace()
  const [roll] = useState(Math.random)
  const greeting = pickGreeting(chats, new Date(), () => roll)
  return (
    <Stagger
      data-slot="home-center"
      className="flex flex-1 flex-col items-center justify-center gap-3 pb-[12vh] text-center"
    >
      <Rise className="flex flex-col items-center gap-3">
        <AsciiMark speaks />
        <GreetingText text={greeting} />
      </Rise>
    </Stagger>
  )
}

const pendingDeletes = new Map<string, ReturnType<typeof setTimeout>>()

export function useDiscardWhenEmpty(
  chatId: string,
  loaded: { id: string; empty: boolean } | undefined,
) {
  const { deleteChat } = useWorkspace()
  const known = useRef(new Map<string, boolean>())
  const remove = useRef(deleteChat)
  remove.current = deleteChat
  if (loaded !== undefined) known.current.set(loaded.id, loaded.empty)
  useEffect(() => {
    clearTimeout(pendingDeletes.get(chatId))
    pendingDeletes.delete(chatId)
    const seen = known.current
    return () => {
      const empty = seen.get(chatId)
      seen.delete(chatId)
      if (empty !== true) return
      pendingDeletes.set(
        chatId,
        setTimeout(() => {
          pendingDeletes.delete(chatId)
          void remove.current(chatId).catch(() => undefined)
        }),
      )
    }
  }, [chatId])
}
