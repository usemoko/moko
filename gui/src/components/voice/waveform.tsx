import { cn } from '@moko/ui/lib/utils'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { pushLevel, waveformBars } from '../../lib/voice/levels'

const BAR_PITCH_PX = 5
const SAMPLE_MS = 50
const STILL_SAMPLE_MS = 250
const MIN_BAR = 0.12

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
    const measure = () => setCount(Math.max(1, Math.floor(element.clientWidth / BAR_PITCH_PX)))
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

  return (
    <div
      ref={container}
      role="img"
      aria-label={label}
      className={cn('flex h-8 w-full items-center justify-end gap-0.5 overflow-hidden', className)}
    >
      {waveformBars(history, count).map((bar, index) =>
        bar.silent ? (
          <span key={index} className="size-[3px] shrink-0 rounded-full bg-muted-foreground/40" />
        ) : (
          <span
            key={index}
            className="w-[3px] shrink-0 rounded-full bg-foreground"
            style={{ height: `${Math.max(MIN_BAR, bar.level) * 100}%` }}
          />
        ),
      )}
    </div>
  )
}
