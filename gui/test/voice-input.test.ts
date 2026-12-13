import { describe, expect, it } from 'vite-plus/test'

import { appendTranscript, createVoiceInput } from '../src/lib/voice/voice-input'
import type { VoiceInputDeps, VoiceModelStatus } from '../src/lib/voice/voice-input'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const installed: VoiceModelStatus = { id: 'parakeet-v3', name: 'Parakeet v3', installed: true }
const missing: VoiceModelStatus = { id: 'parakeet-v3', name: 'Parakeet v3', installed: false }
const clip = new Float32Array(16_000).fill(0.1)

function setup(overrides: Partial<VoiceInputDeps> = {}) {
  const delivered: { text: string; intent: string }[] = []
  const calls: string[] = []
  const deps: VoiceInputDeps = {
    activeModel: async () => installed,
    download: async () => 'done',
    cancelDownload: () => calls.push('cancelDownload'),
    warmUp: () => calls.push('warmUp'),
    startRecording: async () => null,
    stopRecording: async () => clip,
    cancelRecording: () => calls.push('cancelRecording'),
    transcribe: async () => 'hello there',
    deliver: (text, intent) => delivered.push({ text, intent }),
    ...overrides,
  }
  const voice = createVoiceInput(deps)
  return { voice, delivered, calls }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('voice input', () => {
  it('starts recording on toggle when the active model is installed', async () => {
    const { voice, calls } = setup()
    expect(voice.state()).toEqual({ phase: 'idle' })
    voice.toggle()
    await settle()
    expect(voice.state()).toEqual({ phase: 'recording' })
    expect(calls).toContain('warmUp')
  })

  it('inserts the transcript when stopped', async () => {
    const { voice, delivered } = setup()
    voice.toggle()
    await settle()
    voice.stop('insert')
    expect(voice.state()).toEqual({ phase: 'transcribing', intent: 'insert' })
    await settle()
    expect(delivered).toEqual([{ text: 'hello there', intent: 'insert' }])
    expect(voice.state()).toEqual({ phase: 'idle' })
  })

  it('toggling while recording stops and inserts', async () => {
    const { voice, delivered } = setup()
    voice.toggle()
    await settle()
    voice.toggle()
    await settle()
    expect(delivered).toEqual([{ text: 'hello there', intent: 'insert' }])
  })

  it('sends the transcript when stopped with send', async () => {
    const { voice, delivered } = setup()
    voice.toggle()
    await settle()
    voice.stop('send')
    await settle()
    expect(delivered).toEqual([{ text: 'hello there', intent: 'send' }])
  })

  it('downloads a missing model with progress, then records', async () => {
    const download = deferred<'done' | 'cancelled'>()
    let report: ((fraction: number) => void) | undefined
    const { voice } = setup({
      activeModel: async () => missing,
      download: (_id, onProgress) => {
        report = (fraction) => onProgress({ stage: 'downloading', fraction })
        return download.promise
      },
    })
    voice.toggle()
    await settle()
    expect(voice.state()).toEqual({
      phase: 'downloading',
      name: 'Parakeet v3',
      stage: 'downloading',
      fraction: 0,
    })
    report?.(0.5)
    expect(voice.state()).toMatchObject({ phase: 'downloading', fraction: 0.5 })
    download.resolve('done')
    await settle()
    expect(voice.state()).toEqual({ phase: 'recording' })
  })

  it('toggling during a download cancels it', async () => {
    const download = deferred<'done' | 'cancelled'>()
    const { voice, calls } = setup({
      activeModel: async () => missing,
      download: () => download.promise,
    })
    voice.toggle()
    await settle()
    voice.toggle()
    expect(voice.state()).toEqual({ phase: 'idle' })
    expect(calls).toContain('cancelDownload')
    download.reject(new Error('Download cancelled'))
    await settle()
    expect(voice.state()).toEqual({ phase: 'idle' })
  })

  it('ends quietly when the download is cancelled elsewhere', async () => {
    const download = deferred<'done' | 'cancelled'>()
    const { voice, calls } = setup({
      activeModel: async () => missing,
      download: () => download.promise,
    })
    voice.toggle()
    await settle()
    download.resolve('cancelled')
    await settle()
    expect(voice.state()).toEqual({ phase: 'idle' })
    expect(calls).not.toContain('warmUp')
  })

  it('shows a failed download with a retry that starts over', async () => {
    let attempts = 0
    const { voice } = setup({
      activeModel: async () => missing,
      download: async () => {
        attempts += 1
        if (attempts === 1) throw new Error('connection reset')
        return 'done'
      },
    })
    voice.toggle()
    await settle()
    expect(voice.state()).toEqual({
      phase: 'error',
      message: 'Couldn’t download Parakeet v3: connection reset',
    })
    voice.retry()
    await settle()
    expect(voice.state()).toEqual({ phase: 'recording' })
  })

  it('shows a mic error', async () => {
    const { voice } = setup({
      startRecording: async () => ({ kind: 'denied', message: 'Microphone access is blocked.' }),
    })
    voice.toggle()
    await settle()
    expect(voice.state()).toEqual({ phase: 'error', message: 'Microphone access is blocked.' })
  })

  it('keeps the clip when transcription fails so retry transcribes it again', async () => {
    let attempts = 0
    const clips: Float32Array[] = []
    const { voice, delivered } = setup({
      transcribe: async (pcm) => {
        clips.push(pcm)
        attempts += 1
        if (attempts === 1) throw new Error('model crashed')
        return 'second try'
      },
    })
    voice.toggle()
    await settle()
    voice.stop('send')
    await settle()
    expect(voice.state()).toEqual({
      phase: 'error',
      message: 'Couldn’t transcribe that: model crashed',
    })
    voice.retry()
    expect(voice.state()).toEqual({ phase: 'transcribing', intent: 'send' })
    await settle()
    expect(clips[1]).toBe(clips[0])
    expect(delivered).toEqual([{ text: 'second try', intent: 'send' }])
  })

  it('reports when no speech was heard instead of delivering nothing', async () => {
    const { voice, delivered } = setup({ transcribe: async () => '  ' })
    voice.toggle()
    await settle()
    voice.stop('insert')
    await settle()
    expect(delivered).toEqual([])
    expect(voice.state()).toEqual({ phase: 'error', message: 'Didn’t catch any speech.' })
  })

  it('dismiss clears an error', async () => {
    const { voice } = setup({ transcribe: async () => '' })
    voice.toggle()
    await settle()
    voice.stop('insert')
    await settle()
    voice.dismiss()
    expect(voice.state()).toEqual({ phase: 'idle' })
  })

  it('toggling while the mic is starting cancels the recording', async () => {
    const started = deferred<null>()
    const { voice, calls } = setup({ startRecording: () => started.promise })
    voice.toggle()
    await settle()
    expect(voice.state()).toEqual({ phase: 'starting' })
    voice.toggle()
    expect(voice.state()).toEqual({ phase: 'idle' })
    expect(calls).toContain('cancelRecording')
    started.resolve(null)
    await settle()
    expect(voice.state()).toEqual({ phase: 'idle' })
  })

  it('ignores toggles while transcribing', async () => {
    const text = deferred<string>()
    const { voice } = setup({ transcribe: () => text.promise })
    voice.toggle()
    await settle()
    voice.stop('insert')
    voice.toggle()
    expect(voice.state()).toEqual({ phase: 'transcribing', intent: 'insert' })
  })

  it('notifies subscribers of changes', async () => {
    const { voice } = setup()
    const phases: string[] = []
    voice.subscribe(() => phases.push(voice.state().phase))
    voice.toggle()
    await settle()
    expect(phases).toEqual(['preparing', 'starting', 'recording'])
  })
})

describe('appendTranscript', () => {
  it('fills an empty draft', () => {
    expect(appendTranscript('', 'hello')).toBe('hello')
  })

  it('adds a space after existing text', () => {
    expect(appendTranscript('so', 'what next')).toBe('so what next')
  })

  it('keeps existing trailing whitespace', () => {
    expect(appendTranscript('first line\n', 'second')).toBe('first line\nsecond')
  })
})
