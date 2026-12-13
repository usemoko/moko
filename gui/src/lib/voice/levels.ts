export const SILENCE_LEVEL = 0.08

const FLOOR_DB = -60
const CEILING_DB = -12

export type WaveformBar = { level: number; silent: boolean }

export function levelFromSamples(samples: Float32Array): number {
  if (samples.length === 0) {
    return 0
  }
  let sum = 0
  for (const sample of samples) {
    sum += sample * sample
  }
  const rms = Math.sqrt(sum / samples.length)
  if (rms === 0) {
    return 0
  }
  const db = 20 * Math.log10(rms)
  return Math.min(1, Math.max(0, (db - FLOOR_DB) / (CEILING_DB - FLOOR_DB)))
}

export function pushLevel(history: readonly number[], level: number, limit: number): number[] {
  const next = [...history, level]
  return next.length > limit ? next.slice(next.length - limit) : next
}

export function waveformBars(history: readonly number[], count: number): WaveformBar[] {
  const recent = history.slice(Math.max(0, history.length - count))
  const padding = Array.from({ length: count - recent.length }, () => ({ level: 0, silent: true }))
  return [...padding, ...recent.map((level) => ({ level, silent: level < SILENCE_LEVEL }))]
}

const WAVE_RAMP = '.:-=+*#'
const SILENT_CELL = '·'

export function asciiWaveColumn(bar: WaveformBar, rows: number): string[] {
  const half = (rows - 1) / 2
  return Array.from({ length: rows }, (_, row) => {
    const distance = Math.abs(row - half)
    const blank = distance === 0 ? SILENT_CELL : ' '
    if (bar.silent) return blank
    const cover = Math.min(1, bar.level * (half + 1) - distance)
    if (cover <= 0) return blank
    const intensity = cover * (0.55 + 0.45 * bar.level)
    return WAVE_RAMP[Math.min(WAVE_RAMP.length - 1, Math.floor(intensity * WAVE_RAMP.length))]
  })
}

const FLOOR_PERCENTILE = 0.2
const MIN_SPAN = 0.15

export function relativeLevels(history: readonly number[]): number[] {
  if (history.length === 0) return []
  const sorted = [...history].sort((a, b) => a - b)
  const floor = sorted[Math.floor((sorted.length - 1) * FLOOR_PERCENTILE)]
  const peak = Math.max(sorted[sorted.length - 1], floor + MIN_SPAN)
  return history.map((level) => Math.min(1, Math.max(0, (level - floor) / (peak - floor))))
}
