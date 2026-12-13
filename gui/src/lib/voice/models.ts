import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { UnlistenFn } from '@tauri-apps/api/event'

import { errorMessage } from './error-message'

export type VoiceModel = {
  id: string
  name: string
  bytes: number | null
  installed: boolean
  source: 'hf-cache' | 'app' | 'custom' | null
  active: boolean
  deletable: boolean
  downloading: boolean
  custom: boolean
}

export type DownloadStage = 'downloading' | 'verifying' | 'done' | 'failed' | 'cancelled'

export type DownloadEvent = {
  id: string
  stage: DownloadStage
  downloaded: number
  total: number
  error: string | null
}

export type DownloadProgress = {
  stage: 'downloading' | 'verifying' | 'failed'
  downloaded: number
  total: number
  fraction: number
  error?: string
}

export type DownloadProgressMap = Readonly<Record<string, DownloadProgress>>

const DOWNLOAD_EVENT = 'voice-model-download'
const DOWNLOAD_CANCELLED = 'Download cancelled'

export function isDownloadCancelled(error: unknown): boolean {
  return errorMessage(error) === DOWNLOAD_CANCELLED
}

export function downloadFraction({
  downloaded,
  total,
}: {
  downloaded: number
  total: number
}): number {
  return total > 0 ? Math.min(1, downloaded / total) : 0
}

export function applyDownloadEvent(
  progress: DownloadProgressMap,
  event: DownloadEvent,
): DownloadProgressMap {
  const { [event.id]: _previous, ...rest } = progress
  if (event.stage === 'done' || event.stage === 'cancelled') {
    return rest
  }
  const entry: DownloadProgress = {
    stage: event.stage,
    downloaded: event.downloaded,
    total: event.total,
    fraction: downloadFraction(event),
  }
  if (event.error !== null) {
    entry.error = event.error
  }
  return { ...rest, [event.id]: entry }
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) {
    return `${Number((bytes / 1e9).toFixed(1))} GB`
  }
  if (bytes >= 1e6) {
    return `${Math.round(bytes / 1e6)} MB`
  }
  if (bytes >= 1e3) {
    return `${Math.round(bytes / 1e3)} KB`
  }
  return `${bytes} B`
}

export function listVoiceModels(): Promise<VoiceModel[]> {
  return invoke('list_voice_models')
}

export function downloadVoiceModel(id: string): Promise<void> {
  return invoke('download_voice_model', { id })
}

export function cancelVoiceModelDownload(id: string): Promise<void> {
  return invoke('cancel_voice_model_download', { id })
}

export function deleteVoiceModel(id: string): Promise<void> {
  return invoke('delete_voice_model', { id })
}

export function addVoiceModelFile(path: string): Promise<string> {
  return invoke('add_voice_model_file', { path })
}

export function setActiveVoiceModel(id: string): Promise<void> {
  return invoke('set_active_voice_model', { id })
}

export function loadActiveVoiceModel(): Promise<void> {
  return invoke('stt_load_active_model')
}

export function transcribe(pcm: Float32Array): Promise<string> {
  return invoke('stt_transcribe', new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength))
}

export function onVoiceModelDownload(handler: (event: DownloadEvent) => void): Promise<UnlistenFn> {
  return listen<DownloadEvent>(DOWNLOAD_EVENT, (event) => {
    handler(event.payload)
  })
}
