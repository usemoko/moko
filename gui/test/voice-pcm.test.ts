import { describe, expect, it } from 'vite-plus/test'

import { TARGET_SAMPLE_RATE, toMono16k } from '../src/lib/voice/pcm'

function sine(freq: number, rate: number, seconds: number, amplitude = 0.5) {
  const out = new Float32Array(Math.round(rate * seconds))
  for (let i = 0; i < out.length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / rate)
  }
  return out
}

function peak(samples: Float32Array, from = 0) {
  let max = 0
  for (let i = from; i < samples.length; i++) {
    max = Math.max(max, Math.abs(samples[i]))
  }
  return max
}

describe('toMono16k', () => {
  it('targets 16 kHz', () => {
    expect(TARGET_SAMPLE_RATE).toBe(16_000)
  })

  it('downsamples one second of 48 kHz audio to 16000 samples', () => {
    const out = toMono16k([new Float32Array(48_000).fill(0.25)], 48_000)
    expect(out).toBeInstanceOf(Float32Array)
    expect(out.length).toBe(16_000)
    expect(out.every((v) => Math.abs(v - 0.25) < 1e-6)).toBe(true)
  })

  it('downsamples 44.1 kHz to the matching duration at 16 kHz', () => {
    const out = toMono16k([new Float32Array(44_100 * 2)], 44_100)
    expect(out.length).toBe(32_000)
  })

  it('passes 16 kHz mono through unchanged', () => {
    const input = Float32Array.from([0, 0.5, -0.5, 1, -1])
    expect(Array.from(toMono16k([input], 16_000))).toEqual(Array.from(input))
  })

  it('averages stereo channels into mono', () => {
    const left = Float32Array.from([1, 1, 0.5, 0])
    const right = Float32Array.from([0, -1, 0.5, 1])
    expect(Array.from(toMono16k([left, right], 16_000))).toEqual([0.5, 0, 0.5, 0.5])
  })

  it('keeps a speech-band tone at its amplitude', () => {
    const out = toMono16k([sine(440, 48_000, 0.5)], 48_000)
    expect(peak(out)).toBeGreaterThan(0.45)
    expect(peak(out)).toBeLessThanOrEqual(0.5)
  })

  it('attenuates a tone above the 8 kHz Nyquist limit instead of aliasing it', () => {
    const out = toMono16k([sine(15_000, 48_000, 0.5)], 48_000)
    expect(peak(out, 100)).toBeLessThan(0.2)
  })

  it('upsamples 8 kHz audio by interpolating', () => {
    const out = toMono16k([Float32Array.from([0, 1, 0])], 8_000)
    expect(out.length).toBe(6)
    expect(out[0]).toBe(0)
    expect(out[1]).toBeCloseTo(0.5)
    expect(out[2]).toBe(1)
  })

  it('returns an empty buffer for no input', () => {
    expect(toMono16k([], 48_000).length).toBe(0)
    expect(toMono16k([new Float32Array(0)], 48_000).length).toBe(0)
  })
})
