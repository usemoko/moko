import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'

import { transition } from '../../lib/motion'

const body = String.raw` {"""}
 -"-"-`

function useIdle(min: number, spread: number, hold: number): boolean {
  const [active, setActive] = useState(false)
  const still = useReducedMotion()
  useEffect(() => {
    if (still) return
    let timer: ReturnType<typeof setTimeout>
    const schedule = (): void => {
      timer = setTimeout(
        () => {
          setActive(true)
          timer = setTimeout(() => {
            setActive(false)
            schedule()
          }, hold)
        },
        min + Math.random() * spread,
      )
    }
    schedule()
    return () => clearTimeout(timer)
  }, [min, spread, hold, still])
  return active
}

const LINES = [
  'hoo’s ready to learn?',
  'pick a goal, any goal',
  'try explaining it to me',
  '*ruffles feathers*',
  'owl be here if you need me :>',
  'no rush. take your time',
  'what are you curious about?',
  '*stretches wings*',
  'oh hi',
  'what are we working on?',
  'i was just napping',
  'got a question for me?',
  'try a different palette in settings. i look great in gruvbox :>',
  'i’d high five you, but, you know. wings',
  'i do a little hop every time you figure something out',
  'i bet a whole mouse you’ll get this one',
  'bring me back something you learned. i collect them',
]

function useLine(enabled: boolean): string | undefined {
  const [line, setLine] = useState<string>()
  const still = useReducedMotion()
  useEffect(() => {
    if (still || !enabled) return
    let timer: ReturnType<typeof setTimeout>
    let last = -1
    const schedule = (delay: number): void => {
      timer = setTimeout(() => {
        let next = Math.floor(Math.random() * LINES.length)
        if (next === last) next = (next + 1) % LINES.length
        last = next
        setLine(LINES[next])
        timer = setTimeout(() => {
          setLine(undefined)
          schedule(10000 + Math.random() * 10000)
        }, 4000)
      }, delay)
    }
    schedule(2500)
    return () => {
      clearTimeout(timer)
      setLine(undefined)
    }
  }, [still, enabled])
  return line
}

export function AsciiMark({ speaks = false }: { speaks?: boolean }) {
  const blinking = useIdle(3000, 4000, 160)
  const tilted = useIdle(8000, 7000, 1400)
  const line = useLine(speaks)
  return (
    <div className="relative hidden sm:block" aria-hidden="true">
      <AnimatePresence>
        {line === undefined ? undefined : (
          <motion.span
            key={line}
            className="pointer-events-none absolute top-0 left-full ml-2 origin-bottom-left whitespace-nowrap rounded-md rounded-bl-none border bg-card px-2 py-1 text-meta"
            initial={{ opacity: 0, scale: 0.95, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, transition: transition.fast }}
          >
            {line}
          </motion.span>
        )}
      </AnimatePresence>
      <pre className="pointer-events-none font-mono text-meta leading-tight text-muted-foreground/40 select-none">
        <motion.span
          className="inline-block origin-[50%_100%]"
          animate={{ rotate: tilted ? -12 : 0 }}
          transition={{ type: 'spring', duration: 0.5, bounce: 0.2 }}
        >
          {String.raw`  ,_,
 (${blinking ? '-,-' : 'o,o'})`}
        </motion.span>
        {'\n'}
        {body}
      </pre>
    </div>
  )
}
