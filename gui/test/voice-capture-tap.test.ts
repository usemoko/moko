import { describe, expect, it } from 'vite-plus/test'

import { TAP_SOURCE } from '../src/lib/voice/capture'

type Message = { channels: Float32Array[]; final: boolean }

interface Processor {
  process: (inputs: Float32Array[][]) => boolean
  port: { onmessage: ((event: { data: unknown }) => void) | null }
}

function loadTap() {
  const posted: Message[] = []
  let Tap: (new () => Processor) | undefined
  class AudioWorkletProcessor {
    port = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage: (message: Message) => posted.push(message),
    }
  }
  const registerProcessor = (_name: string, processor: new () => Processor) => {
    Tap = processor
  }
  new Function('registerProcessor', 'AudioWorkletProcessor', TAP_SOURCE)(
    registerProcessor,
    AudioWorkletProcessor,
  )
  if (!Tap) throw new Error('tap processor was not registered')
  return { tap: new Tap(), posted }
}

const quantum = (value: number) => [[new Float32Array(128).fill(value)]]

describe('PCM tap worklet', () => {
  it('posts audio in batches', () => {
    const { tap, posted } = loadTap()
    for (let i = 0; i < 16; i++) tap.process(quantum(0.1))
    expect(posted).toHaveLength(1)
    expect(posted[0]?.channels[0]).toHaveLength(2048)
    expect(posted[0]?.final).toBe(false)
  })

  it('flushes the partial batch when asked, so the end of speech is kept', () => {
    const { tap, posted } = loadTap()
    for (let i = 0; i < 18; i++) tap.process(quantum(0.2))
    tap.port.onmessage?.({ data: 'flush' })
    expect(posted).toHaveLength(2)
    expect(posted[1]?.final).toBe(true)
    expect(posted[1]?.channels[0]).toHaveLength(256)
    expect(posted[1]?.channels[0]?.[255]).toBeCloseTo(0.2)
  })

  it('answers a flush with no buffered audio', () => {
    const { tap, posted } = loadTap()
    tap.port.onmessage?.({ data: 'flush' })
    expect(posted).toEqual([{ channels: [], final: true }])
  })
})
