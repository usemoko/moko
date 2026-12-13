import { mixDown, toMono16k } from './pcm'

export const RECORDING_CAP_MS = 10 * 60 * 1000

export type Recording = {
  append: (channels: readonly Float32Array[]) => boolean
  elapsedMs: () => number
  full: () => boolean
  toPcm: () => Float32Array
}

export function createRecording({
  sampleRate,
  capMs = RECORDING_CAP_MS,
}: {
  sampleRate: number
  capMs?: number
}): Recording {
  const capSamples = Math.round((capMs * sampleRate) / 1000)
  const blockSize = Math.max(1, Math.round(sampleRate))
  const blocks: Float32Array[] = []
  let pending = new Float32Array(blockSize)
  let pendingLength = 0
  let total = 0

  const flush = () => {
    if (pendingLength === 0) {
      return
    }
    blocks.push(toMono16k([pending.subarray(0, pendingLength)], sampleRate))
    pending = new Float32Array(blockSize)
    pendingLength = 0
  }

  return {
    append(channels) {
      if (total >= capSamples || channels.length === 0) {
        return total >= capSamples
      }
      const mono = mixDown(channels)
      const take = Math.min(mono.length, capSamples - total)
      let offset = 0
      while (offset < take) {
        const count = Math.min(take - offset, blockSize - pendingLength)
        pending.set(mono.subarray(offset, offset + count), pendingLength)
        pendingLength += count
        offset += count
        if (pendingLength === blockSize) {
          flush()
        }
      }
      total += take
      return total >= capSamples
    },
    elapsedMs: () => (total * 1000) / sampleRate,
    full: () => total >= capSamples,
    toPcm() {
      flush()
      const length = blocks.reduce((sum, block) => sum + block.length, 0)
      const pcm = new Float32Array(length)
      let offset = 0
      for (const block of blocks) {
        pcm.set(block, offset)
        offset += block.length
      }
      return pcm
    },
  }
}
