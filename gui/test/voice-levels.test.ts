import { describe, expect, it } from 'vite-plus/test'

import { SILENCE_LEVEL, levelFromSamples, pushLevel, waveformBars } from '../src/lib/voice/levels'

function tone(rms: number, length = 2048) {
  const amplitude = rms * Math.SQRT2
  return Float32Array.from({ length }, (_, i) => amplitude * Math.sin((2 * Math.PI * i) / 64))
}

describe('levelFromSamples', () => {
  it('reads digital silence as zero', () => {
    expect(levelFromSamples(new Float32Array(1024))).toBe(0)
  })

  it('reads room noise around -60 dBFS as silence', () => {
    expect(levelFromSamples(tone(0.001))).toBeLessThan(SILENCE_LEVEL)
  })

  it('reads a near full-scale signal as the top of the range', () => {
    expect(levelFromSamples(tone(0.7))).toBe(1)
  })

  it('places normal speech loudness in the upper middle', () => {
    const level = levelFromSamples(tone(0.05))
    expect(level).toBeGreaterThan(0.5)
    expect(level).toBeLessThan(0.95)
  })

  it('rises with loudness', () => {
    const quiet = levelFromSamples(tone(0.005))
    const louder = levelFromSamples(tone(0.02))
    expect(louder).toBeGreaterThan(quiet)
    expect(quiet).toBeGreaterThan(SILENCE_LEVEL)
  })
})

describe('pushLevel', () => {
  it('appends the newest level and drops the oldest past the limit', () => {
    expect(pushLevel([0.1, 0.2, 0.3], 0.4, 3)).toEqual([0.2, 0.3, 0.4])
    expect(pushLevel([0.1], 0.4, 3)).toEqual([0.1, 0.4])
  })
})

describe('waveformBars', () => {
  it('returns exactly the requested number of bars with the newest on the right', () => {
    const bars = waveformBars([0.5, 0.9], 4)
    expect(bars).toHaveLength(4)
    expect(bars[3].level).toBe(0.9)
    expect(bars[2].level).toBe(0.5)
  })

  it('pads missing history on the left with silent dots', () => {
    const bars = waveformBars([0.5], 3)
    expect(bars.map((bar) => bar.silent)).toEqual([true, true, false])
  })

  it('keeps only the most recent levels when history is longer than the bar count', () => {
    expect(waveformBars([0.2, 0.3, 0.4, 0.5], 2).map((bar) => bar.level)).toEqual([0.4, 0.5])
  })

  it('marks quiet levels as silent dots', () => {
    const bars = waveformBars([0, SILENCE_LEVEL / 2, 0.6], 3)
    expect(bars.map((bar) => bar.silent)).toEqual([true, true, false])
  })
})
