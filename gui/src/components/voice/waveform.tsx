import { cn } from '@moko/ui/lib/utils'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'

import { asciiWaveColumn, pushLevel, waveformBars } from '../../lib/voice/levels'

const ROWS = 9
const FONT_PX = 4
const LINE_PX = 3.5
const SAMPLE_MS = 50
const STILL_SAMPLE_MS = 250
const SILENT_ALPHA = 0.6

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

function draw(canvas: HTMLCanvasElement, accent: string, history: readonly number[]): number {
  const context = canvas.getContext('2d')
  if (!context) return 0
  const ratio = window.devicePixelRatio || 1
  const width = canvas.clientWidth
  const height = ROWS * LINE_PX
  if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio)
  if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio)
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)
  context.font = `${FONT_PX}px ui-monospace, monospace`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const ink = getComputedStyle(canvas).color
  const center = (ROWS - 1) / 2
  const cell = context.measureText('0').width || FONT_PX * 0.6
  const count = Math.max(1, Math.floor(width / cell))
  const bars = waveformBars(history, count)
  bars.forEach((bar, column) => {
    const x = width - (count - column - 0.5) * cell
    asciiWaveColumn(bar, ROWS).forEach((character, row) => {
      if (character === ' ') return
      const onCenter = row === center
      context.fillStyle = onCenter ? accent : ink
      context.globalAlpha = bar.silent ? SILENT_ALPHA : 1
      context.fillText(character, x, (row + 0.5) * LINE_PX)
    })
  })
  context.globalAlpha = 1
  return count
}

export function Waveform({ readLevel, label = 'Microphone level', className }: WaveformProps) {
  const still = useReducedMotion() === true
  const canvas = useRef<HTMLCanvasElement>(null)
  const accent = useRef<HTMLSpanElement>(null)
  const read = useRef(readLevel)

  useEffect(() => {
    read.current = readLevel
  }, [readLevel])

  useEffect(() => {
    let frame = 0
    let last = 0
    let count = 1
    let history: number[] = []
    const interval = still ? STILL_SAMPLE_MS : SAMPLE_MS
    const tick = (now: number) => {
      const element = canvas.current
      if (element && now - last >= interval) {
        last = now
        const level = read.current()
        history = still ? stillHistory(level, count) : pushLevel(history, level, count)
        const accentColor = accent.current ? getComputedStyle(accent.current).color : ''
        count = draw(element, accentColor, history) || count
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [still])

  return (
    <>
      <span ref={accent} hidden className="text-primary" />
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        style={{ height: ROWS * LINE_PX }}
        className={cn(
          'block w-full text-foreground [mask-image:linear-gradient(to_right,transparent,black_35%)]',
          className,
        )}
      />
    </>
  )
}
