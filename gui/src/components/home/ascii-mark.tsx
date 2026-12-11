import { useEffect, useState } from 'react'

const body = String.raw` {"""}
 -"-"-`

function prefersMotion(): boolean {
  return (
    Boolean(window.matchMedia) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function useIdle(min: number, spread: number, hold: number): boolean {
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (!prefersMotion()) return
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
  }, [min, spread, hold])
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

function useLine(): string | undefined {
  const [line, setLine] = useState<string>()
  useEffect(() => {
    if (!prefersMotion()) return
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
    return () => clearTimeout(timer)
  }, [])
  return line
}

export function AsciiMark() {
  const blinking = useIdle(3000, 4000, 160)
  const tilted = useIdle(8000, 7000, 1400)
  const line = useLine()
  const [shown, setShown] = useState(line)
  if (line !== undefined && line !== shown) setShown(line)
  return (
    <div className="relative hidden sm:block" aria-hidden="true">
      <span
        className="pointer-events-none absolute top-0 left-full ml-2 whitespace-nowrap rounded-md rounded-bl-none border bg-card px-2 py-1 text-meta transition-[opacity,translate] duration-300 ease-[var(--ease-out)]"
        style={{ opacity: line ? 1 : 0, translate: line ? '0 0' : '0 4px' }}
      >
        {shown}
      </span>
      <pre className="pointer-events-none font-mono text-meta leading-tight text-muted-foreground/40 select-none">
        <span
          className="inline-block origin-[50%_100%] transition-transform duration-300 ease-[var(--ease-out)]"
          style={{ transform: tilted ? 'rotate(-12deg)' : 'none' }}
        >
          {String.raw`  ,_,
 (${blinking ? '-,-' : 'o,o'})`}
        </span>
        {'\n'}
        {body}
      </pre>
    </div>
  )
}
