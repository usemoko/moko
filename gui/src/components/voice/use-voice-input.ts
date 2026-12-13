import { isTauri } from '@tauri-apps/api/core'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import {
  cancelVoiceModelDownload,
  downloadVoiceModel,
  listVoiceModels,
  loadActiveVoiceModel,
  onVoiceModelDownload,
  transcribe,
} from '../../lib/voice/models'
import { createVoiceInput } from '../../lib/voice/voice-input'
import type {
  VoiceDownloadProgress,
  VoiceInput,
  VoiceInputState,
  VoiceIntent,
  VoiceModelStatus,
} from '../../lib/voice/voice-input'
import { useVoiceRecorder } from './use-voice-recorder'
import type { VoiceRecorder } from './use-voice-recorder'

export interface ComposerVoice {
  state: VoiceInputState
  toggle: () => void
  stop: (intent: VoiceIntent) => void
  retry: () => void
  dismiss: () => void
  readLevel: () => number
}

async function activeModel(): Promise<VoiceModelStatus> {
  const models = await listVoiceModels()
  const active = models.find((model) => model.active)
  if (!active) throw new Error('none is selected in Settings → Voice')
  if (active.custom && !active.installed) {
    throw new Error(`the file for ${active.name} is missing; pick another in Settings → Voice`)
  }
  return { id: active.id, name: active.name, installed: active.installed }
}

async function download(
  id: string,
  onProgress: (progress: VoiceDownloadProgress) => void,
): Promise<void> {
  const unlisten = await onVoiceModelDownload((event) => {
    if (event.id !== id) return
    if (event.stage === 'downloading' || event.stage === 'verifying') {
      const fraction = event.total > 0 ? Math.min(1, event.downloaded / event.total) : 0
      onProgress({ stage: event.stage, fraction })
    }
  })
  try {
    await downloadVoiceModel(id)
  } finally {
    unlisten()
  }
}

function errorOf(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

const IDLE: VoiceInputState = { phase: 'idle' }
const noop = (): void => {}

function isVoiceShortcut(event: KeyboardEvent): boolean {
  return event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'Space'
}

export function useVoiceInput({
  deliver,
  enabled,
}: {
  deliver: (text: string, intent: VoiceIntent) => void
  enabled: boolean
}): ComposerVoice | undefined {
  const [available] = useState(isTauri)
  const [voice, setVoice] = useState<VoiceInput>()
  const recorder = useVoiceRecorder({ onCap: () => voice?.stop('insert') })
  const recorderRef = useRef<VoiceRecorder>(recorder)
  const deliverRef = useRef(deliver)
  useEffect(() => {
    recorderRef.current = recorder
    deliverRef.current = deliver
  })

  useEffect(() => {
    if (!available) return
    const created = createVoiceInput({
      activeModel,
      download,
      cancelDownload: (id) => void cancelVoiceModelDownload(id).catch(noop),
      warmUp: () => void loadActiveVoiceModel().catch(noop),
      startRecording: () => recorderRef.current.start(),
      stopRecording: () => recorderRef.current.stop(),
      cancelRecording: () => recorderRef.current.cancel(),
      transcribe: (pcm) =>
        transcribe(pcm).catch((error: unknown) => Promise.reject(errorOf(error))),
      deliver: (text, intent) => deliverRef.current(text, intent),
    })
    setVoice(created)
    return () => created.dispose()
  }, [available])

  const state = useSyncExternalStore(voice?.subscribe ?? (() => noop), voice?.state ?? (() => IDLE))

  useEffect(() => {
    if (!voice || !enabled) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!isVoiceShortcut(event) || event.repeat) return
      event.preventDefault()
      voice.toggle()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [voice, enabled])

  if (!voice) return undefined
  return {
    state,
    toggle: voice.toggle,
    stop: voice.stop,
    retry: voice.retry,
    dismiss: voice.dismiss,
    readLevel: recorder.readLevel,
  }
}
