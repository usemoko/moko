import { describe, expect, it } from 'vite-plus/test'

import { RECORDING_CAP_MS, createRecording } from '../src/lib/voice/recording'

const second = (rate: number, value = 0.1) => [new Float32Array(rate).fill(value)]

describe('createRecording', () => {
  it('caps recordings at ten minutes', () => {
    expect(RECORDING_CAP_MS).toBe(600_000)
  })

  it('collects appended chunks into 16 kHz mono PCM', () => {
    const recording = createRecording({ sampleRate: 48_000 })
    recording.append(second(48_000))
    recording.append(second(48_000, -0.1))
    expect(recording.elapsedMs()).toBe(2000)
    const pcm = recording.toPcm()
    expect(pcm.length).toBe(32_000)
    expect(pcm[0]).toBeCloseTo(0.1)
    expect(pcm[31_999]).toBeCloseTo(-0.1)
  })

  it('reports full and truncates at the cap', () => {
    const recording = createRecording({ sampleRate: 48_000, capMs: 2500 })
    expect(recording.append(second(48_000))).toBe(false)
    expect(recording.append(second(48_000))).toBe(false)
    expect(recording.append(second(48_000))).toBe(true)
    expect(recording.full()).toBe(true)
    expect(recording.elapsedMs()).toBe(2500)
    expect(recording.toPcm().length).toBe(40_000)
  })

  it('ignores audio appended after it is full', () => {
    const recording = createRecording({ sampleRate: 16_000, capMs: 1000 })
    recording.append(second(16_000))
    expect(recording.append(second(16_000))).toBe(true)
    expect(recording.toPcm().length).toBe(16_000)
  })

  it('mixes stereo chunks to mono', () => {
    const recording = createRecording({ sampleRate: 16_000 })
    recording.append([Float32Array.from([1, 0]), Float32Array.from([0, 0])])
    expect(Array.from(recording.toPcm())).toEqual([0.5, 0])
  })
})
