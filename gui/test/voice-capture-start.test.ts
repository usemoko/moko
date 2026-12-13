import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { startCapture } from '../src/lib/voice/capture'

describe('startCapture', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('releases the microphone when the audio context cannot be created', async () => {
    const stop = vi.fn()
    const stream = { getTracks: () => [{ stop }] }
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn(async () => stream) },
    })
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('no audio device')
        }
      },
    )

    await expect(startCapture(() => {})).rejects.toThrow('no audio device')
    expect(stop).toHaveBeenCalledOnce()
  })
})
