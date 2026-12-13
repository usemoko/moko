import { cn } from '@moko/ui/lib/utils'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { asciiWaveColumn, pushLevel, waveformBars } from '../../lib/voice/levels'

const ROWS = 9
const SAMPLE_MS = 50
const STILL_SAMPLE_MS = 250

export interface WaveformProps {
  readLevel: () => number
  label?: string
  className?: string
}

function stillHistory(level: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const center = (count - 1) / 2
    const distance = center === 0 ? 0 : Math.abs(i - center) / center
    return level * (1 - 0.6 * distance)
  })
}

export function Waveform({ readLevel, label = 'Microphone level', className }: WaveformProps) {
  const still = useReducedMotion() === true
  const container = useRef<HTMLDivElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const read = useRef(readLevel)
  const [count, setCount] = useState(0)
  const [history, setHistory] = useState<number[]>([])

  useEffect(() => {
    read.current = readLevel
  }, [readLevel])

  useEffect(() => {
    const element = container.current
    if (!element) {
      return
    }
    const measure = () => {
      const cell = (probe.current?.getBoundingClientRect().width ?? 70) / 10
      setCount(Math.max(1, Math.floor(element.clientWidth / cell)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (count === 0) {
      return
    }
    let frame = 0
    let last = 0
    const interval = still ? STILL_SAMPLE_MS : SAMPLE_MS
    const tick = (now: number) => {
      if (now - last >= interval) {
        last = now
        const level = read.current()
        setHistory((previous) =>
          still ? stillHistory(level, count) : pushLevel(previous, level, count),
        )
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [count, still])

  const columns = waveformBars(history, count).map((bar) => asciiWaveColumn(bar, ROWS))
  const rows = Array.from({ length: ROWS }, (_, row) =>
    columns.map((column) => column[row]).join(''),
  )
  return (
    <div
      ref={container}
      role="img"
      aria-label={label}
      className={cn(
        'relative flex w-full flex-col items-end justify-center overflow-hidden font-mono text-[5px] leading-[4px] whitespace-pre text-foreground select-none [mask-image:linear-gradient(to_right,transparent,black_35%)]',
        className,
      )}
    >
      <span ref={probe} aria-hidden="true" className="invisible absolute">
        0000000000
      </span>
      {rows.map((text, row) => (
        <span key={row} aria-hidden="true">
          {text}
        </span>
      ))}
    </div>
  )
}
