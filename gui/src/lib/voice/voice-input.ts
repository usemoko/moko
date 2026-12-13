import { errorMessage } from './error-message'
import type { MicError } from './mic-error'

export type VoiceIntent = 'insert' | 'send'

export type VoiceModelStatus = { id: string; name: string; installed: boolean }

export type VoiceDownloadProgress = { stage: 'downloading' | 'verifying'; fraction: number }

export type VoiceInputState =
  | { phase: 'idle' }
  | { phase: 'preparing' }
  | { phase: 'downloading'; name: string; stage: VoiceDownloadProgress['stage']; fraction: number }
  | { phase: 'starting' }
  | { phase: 'recording' }
  | { phase: 'transcribing'; intent: VoiceIntent }
  | { phase: 'error'; message: string }

export interface VoiceInputDeps {
  activeModel: () => Promise<VoiceModelStatus>
  download: (
    id: string,
    onProgress: (progress: VoiceDownloadProgress) => void,
  ) => Promise<'done' | 'cancelled'>
  cancelDownload: (id: string) => void
  warmUp: () => void
  startRecording: () => Promise<MicError | null>
  stopRecording: () => Promise<Float32Array | null>
  cancelRecording: () => void
  transcribe: (pcm: Float32Array) => Promise<string>
  deliver: (text: string, intent: VoiceIntent) => void
}

export interface VoiceInput {
  state: () => VoiceInputState
  subscribe: (listener: () => void) => () => void
  toggle: () => void
  stop: (intent: VoiceIntent) => void
  retry: () => void
  dismiss: () => void
  dispose: () => void
}

const NO_SPEECH = 'Didn’t catch any speech.'

export function appendTranscript(draft: string, text: string): string {
  if (draft === '' || /\s$/u.test(draft)) return draft + text
  return `${draft} ${text}`
}

export function createVoiceInput(deps: VoiceInputDeps): VoiceInput {
  let state: VoiceInputState = { phase: 'idle' }
  let run = 0
  let downloadingId: string | null = null
  let retryAction: (() => void) | null = null
  const listeners = new Set<() => void>()

  const set = (next: VoiceInputState): void => {
    state = next
    for (const listener of listeners) listener()
  }

  const fail = (message: string, retry: (() => void) | null): void => {
    retryAction = retry
    set({ phase: 'error', message })
  }

  const transcribe = async (pcm: Float32Array, intent: VoiceIntent, token: number) => {
    set({ phase: 'transcribing', intent })
    try {
      const text = (await deps.transcribe(pcm)).trim()
      if (token !== run) return
      if (!text) {
        fail(NO_SPEECH, start)
        return
      }
      set({ phase: 'idle' })
      deps.deliver(text, intent)
    } catch (error) {
      if (token !== run) return
      fail(`Couldn’t transcribe that: ${errorMessage(error)}`, () => {
        run += 1
        void transcribe(pcm, intent, run)
      })
    }
  }

  const record = async (token: number): Promise<void> => {
    set({ phase: 'starting' })
    deps.warmUp()
    const error = await deps.startRecording()
    if (token !== run) return
    if (error) {
      fail(error.message, start)
      return
    }
    set({ phase: 'recording' })
  }

  function start(): void {
    run += 1
    const token = run
    retryAction = null
    set({ phase: 'preparing' })
    void (async () => {
      let model: VoiceModelStatus
      try {
        model = await deps.activeModel()
      } catch (error) {
        if (token === run) fail(`Couldn’t find a voice model: ${errorMessage(error)}`, start)
        return
      }
      if (token !== run) return
      if (!model.installed) {
        set({ phase: 'downloading', name: model.name, stage: 'downloading', fraction: 0 })
        downloadingId = model.id
        let outcome: 'done' | 'cancelled'
        try {
          outcome = await deps.download(model.id, (progress) => {
            if (token === run) set({ phase: 'downloading', name: model.name, ...progress })
          })
        } catch (error) {
          if (token === run) fail(`Couldn’t download ${model.name}: ${errorMessage(error)}`, start)
          return
        } finally {
          if (downloadingId === model.id) downloadingId = null
        }
        if (token !== run) return
        if (outcome === 'cancelled') {
          set({ phase: 'idle' })
          return
        }
      }
      await record(token)
    })()
  }

  const abort = (): void => {
    run += 1
    if (state.phase === 'downloading' && downloadingId !== null) {
      deps.cancelDownload(downloadingId)
    }
    if (state.phase === 'starting' || state.phase === 'recording') {
      deps.cancelRecording()
    }
    retryAction = null
    set({ phase: 'idle' })
  }

  const stop = (intent: VoiceIntent): void => {
    if (state.phase !== 'recording') return
    run += 1
    const token = run
    set({ phase: 'transcribing', intent })
    void (async () => {
      const pcm = await deps.stopRecording()
      if (token !== run) return
      if (!pcm || pcm.length === 0) {
        fail(NO_SPEECH, start)
        return
      }
      await transcribe(pcm, intent, token)
    })()
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    toggle() {
      switch (state.phase) {
        case 'idle':
        case 'error':
          start()
          return
        case 'recording':
          stop('insert')
          return
        case 'transcribing':
          return
        default:
          abort()
      }
    },
    stop,
    retry() {
      const action = retryAction
      if (state.phase === 'error' && action) action()
    },
    dismiss() {
      if (state.phase === 'error') {
        retryAction = null
        set({ phase: 'idle' })
      }
    },
    dispose() {
      if (state.phase !== 'idle') abort()
      listeners.clear()
    },
  }
}
