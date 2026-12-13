import { cn } from '@moko/ui/lib/utils'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'

import {
  asciiWaveColumn,
  liftLevel,
  pushLevel,
  smoothLevel,
  waveformBars,
} from '../../lib/voice/levels'

const ROWS = 9
const FONT_PX = 4
const LINE_PX = 3.5
const SAMPLE_MS = 50
const STILL_SAMPLE_MS = 250
const LINE_ALPHA = 1
const DOT_FONT_PX = 6
const OLD_EDGE_FADE = 0.28
const NEW_EDGE_FADE = 0.06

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

function inkOffset(context: CanvasRenderingContext2D, cache: Map<string, number>, glyph: string) {
  let offset = cache.get(glyph)
  if (offset === undefined) {
    const metrics = context.measureText(glyph)
    offset = (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2
    cache.set(glyph, offset)
  }
  return offset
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

  const middle = Math.floor((height * ratio) / 2) / ratio
  context.font = `${FONT_PX}px ui-monospace, monospace`
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  const offsets = new Map<string, number>()
  const cell = context.measureText('0').width || FONT_PX * 0.6
  const count = Math.max(1, Math.floor(width / cell))

  context.globalAlpha = LINE_ALPHA
  context.fillStyle = accent
  context.font = `${DOT_FONT_PX}px ui-monospace, monospace`
  const dot = context.measureText('·')
  const dotY = middle + (dot.actualBoundingBoxAscent - dot.actualBoundingBoxDescent) / 2
  for (let column = 0; column < count; column++) {
    context.fillText('·', width - (count - column - 0.5) * cell, dotY)
  }
  context.font = `${FONT_PX}px ui-monospace, monospace`

  context.fillStyle = getComputedStyle(canvas).color
  waveformBars(history, count).forEach((bar, column) => {
    if (bar.silent) return
    const x = width - (count - column - 0.5) * cell
    const position = count > 1 ? column / (count - 1) : 1
    const edge = Math.min(1, position / OLD_EDGE_FADE, (1 - position) / NEW_EDGE_FADE)
    context.globalAlpha = (0.4 + 0.6 * bar.level) * edge
    asciiWaveColumn(bar, ROWS).forEach((glyph, row) => {
      if (glyph === ' ' || glyph === '·') return
      const y = middle + (row - (ROWS - 1) / 2) * LINE_PX
      context.fillText(glyph, x, y + inkOffset(context, offsets, glyph))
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
    let smoothed = 0
    const interval = still ? STILL_SAMPLE_MS : SAMPLE_MS
    const tick = (now: number) => {
      const element = canvas.current
      if (element && now - last >= interval) {
        smoothed = smoothLevel(smoothed, read.current(), last === 0 ? interval : now - last)
        last = now
        const level = liftLevel(smoothed)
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
        className={cn('block w-full text-foreground', className)}
      />
    </>
  )
}
