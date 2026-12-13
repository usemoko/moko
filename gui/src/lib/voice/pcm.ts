export const TARGET_SAMPLE_RATE = 16_000

export function mixDown(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) {
    return new Float32Array(0)
  }
  if (channels.length === 1) {
    return channels[0]
  }
  const length = Math.min(...channels.map((channel) => channel.length))
  const mono = new Float32Array(length)
  for (const channel of channels) {
    for (let i = 0; i < length; i++) {
      mono[i] += channel[i]
    }
  }
  for (let i = 0; i < length; i++) {
    mono[i] /= channels.length
  }
  return mono
}

export function toMono16k(channels: readonly Float32Array[], sampleRate: number): Float32Array {
  const mono = mixDown(channels)
  if (sampleRate === TARGET_SAMPLE_RATE || mono.length === 0) {
    return Float32Array.from(mono)
  }

  const ratio = sampleRate / TARGET_SAMPLE_RATE
  const out = new Float32Array(Math.round(mono.length / ratio))

  if (ratio > 1) {
    for (let i = 0; i < out.length; i++) {
      const start = Math.floor(i * ratio)
      const end = Math.min(mono.length, Math.max(start + 1, Math.floor((i + 1) * ratio)))
      let sum = 0
      for (let j = start; j < end; j++) {
        sum += mono[j]
      }
      out[i] = sum / (end - start)
    }
    return out
  }

  for (let i = 0; i < out.length; i++) {
    const position = i * ratio
    const index = Math.floor(position)
    const next = Math.min(index + 1, mono.length - 1)
    const fraction = position - index
    out[i] = mono[index] + (mono[next] - mono[index]) * fraction
  }
  return out
}
