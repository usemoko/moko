export const SILENCE_LEVEL = 0.08

const RMS_GAIN = 4
const LIFT_GAIN = 2.5
const LIFT_CURVE = 0.75
const ATTACK_S = 0.075
const RELEASE_S = 0.2

export type WaveformBar = { level: number; silent: boolean }

export function levelFromSamples(samples: Float32Array): number {
  if (samples.length === 0) {
    return 0
  }
  let sum = 0
  for (const sample of samples) {
    sum += sample * sample
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * RMS_GAIN)
}

export function smoothLevel(previous: number, target: number, elapsedMs: number): number {
  const timeConstant = target > previous ? ATTACK_S : RELEASE_S
  return target + (previous - target) * Math.exp(-elapsedMs / 1000 / timeConstant)
}

export function liftLevel(level: number): number {
  return Math.min(1, Math.max(0, level) * LIFT_GAIN) ** LIFT_CURVE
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
