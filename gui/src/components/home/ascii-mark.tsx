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

export function AsciiMark() {
  const blinking = useIdle(3000, 4000, 160)
  const tilted = useIdle(8000, 7000, 1400)
  return (
    <pre
      aria-hidden="true"
      className="pointer-events-none hidden font-mono text-meta leading-tight text-muted-foreground/40 select-none sm:block"
    >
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
  )
}
