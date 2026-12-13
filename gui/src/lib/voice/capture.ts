import { levelFromSamples } from './levels'

export type Capture = {
  sampleRate: number
  readLevel: () => number
  flush: () => Promise<void>
  stop: () => void
}

type TapMessage = { channels: Float32Array[]; final: boolean }

const FLUSH_TIMEOUT_MS = 250

const TAP_NAME = 'moko-pcm-tap'
const TAP_FRAMES = 2048

export const TAP_SOURCE = `
registerProcessor('${TAP_NAME}', class extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buffers = []
    this.length = 0
    this.port.onmessage = (event) => {
      if (event.data === 'flush') {
        this.post(true)
      }
    }
  }
  post(final) {
    const count = this.buffers.length > 0 ? this.buffers[0].length : 0
    const channels = Array.from({ length: count }, (_, c) => {
      const out = new Float32Array(this.length)
      let offset = 0
      for (const buffer of this.buffers) {
        out.set(buffer[c], offset)
        offset += buffer[c].length
      }
      return out
    })
    this.port.postMessage({ channels, final }, channels.map((channel) => channel.buffer))
    this.buffers = []
    this.length = 0
  }
  process(inputs) {
    const input = inputs[0]
    if (input && input.length > 0) {
      this.buffers.push(input.map((channel) => channel.slice()))
      this.length += input[0].length
      if (this.length >= ${TAP_FRAMES}) {
        this.post(false)
      }
    }
    return true
  }
})
`

async function workletTap(
  context: AudioContext,
  onChunk: (channels: Float32Array[]) => void,
): Promise<AudioNode> {
  const url = URL.createObjectURL(new Blob([TAP_SOURCE], { type: 'text/javascript' }))
  try {
    await context.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }
  const node = new AudioWorkletNode(context, TAP_NAME, { numberOfOutputs: 1 })
  node.port.onmessage = (event: MessageEvent<TapMessage>) => {
    if (event.data.channels.length > 0) {
      onChunk(event.data.channels)
    }
  }
  return node
}

function flushTap(tap: AudioNode): Promise<void> {
  if (!(tap instanceof AudioWorkletNode)) {
    return Promise.resolve()
  }
  const { port } = tap
  const deliver = port.onmessage
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, FLUSH_TIMEOUT_MS)
    port.onmessage = (event: MessageEvent<TapMessage>) => {
      deliver?.call(port, event)
      if (event.data.final) {
        clearTimeout(timer)
        resolve()
      }
    }
    port.postMessage('flush')
  })
}

function scriptTap(context: AudioContext, onChunk: (channels: Float32Array[]) => void): AudioNode {
  const node = context.createScriptProcessor(4096, 1, 1)
  node.onaudioprocess = (event) => {
    const { inputBuffer } = event
    const channels = Array.from({ length: inputBuffer.numberOfChannels }, (_, c) =>
      Float32Array.from(inputBuffer.getChannelData(c)),
    )
    onChunk(channels)
  }
  return node
}

export function canCapture(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof AudioContext !== 'undefined'
  )
}

export async function startCapture(onChunk: (channels: Float32Array[]) => void): Promise<Capture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  })
  let context: AudioContext | undefined
  const release = () => {
    for (const track of stream.getTracks()) {
      track.stop()
    }
    void context?.close()
  }

  try {
    context = new AudioContext()
    if (context.state === 'suspended') {
      await context.resume()
    }
    const source = context.createMediaStreamSource(stream)
    const analyser = context.createAnalyser()
    analyser.fftSize = 1024
    const samples = new Float32Array(analyser.fftSize)

    let tap: AudioNode
    try {
      tap = context.audioWorklet ? await workletTap(context, onChunk) : scriptTap(context, onChunk)
    } catch {
      tap = scriptTap(context, onChunk)
    }

    const mute = context.createGain()
    mute.gain.value = 0
    source.connect(analyser)
    source.connect(tap)
    tap.connect(mute)
    mute.connect(context.destination)

    let stopped = false
    return {
      sampleRate: context.sampleRate,
      readLevel() {
        if (stopped) {
          return 0
        }
        analyser.getFloatTimeDomainData(samples)
        return levelFromSamples(samples)
      },
      async flush() {
        if (!stopped) {
          await flushTap(tap)
        }
      },
      stop() {
        if (stopped) {
          return
        }
        stopped = true
        if (tap instanceof AudioWorkletNode) {
          tap.port.onmessage = null
        } else if (tap instanceof ScriptProcessorNode) {
          tap.onaudioprocess = null
        }
        source.disconnect()
        release()
      },
    }
  } catch (error) {
    release()
    throw error
  }
}
