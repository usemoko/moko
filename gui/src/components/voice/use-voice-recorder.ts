import { useCallback, useEffect, useRef } from 'react'

import { canCapture, startCapture } from '../../lib/voice/capture'
import type { Capture } from '../../lib/voice/capture'
import { micError, micErrorOf } from '../../lib/voice/mic-error'
import type { MicError } from '../../lib/voice/mic-error'
import { RECORDING_CAP_MS, createRecording } from '../../lib/voice/recording'
import type { Recording } from '../../lib/voice/recording'

export interface VoiceRecorderOptions {
  capMs?: number
  onCap?: () => void
}

export interface VoiceRecorder {
  start: () => Promise<MicError | null>
  stop: () => Promise<Float32Array | null>
  cancel: () => void
  readLevel: () => number
}

type Session = { capture: Capture | null; recording: Recording | null; cancelled: boolean }

export function useVoiceRecorder(options: VoiceRecorderOptions = {}): VoiceRecorder {
  const capMs = options.capMs ?? RECORDING_CAP_MS
  const session = useRef<Session | null>(null)
  const onCap = useRef(options.onCap)
  useEffect(() => {
    onCap.current = options.onCap
  }, [options.onCap])

  const halt = useCallback((current: Session) => {
    current.capture?.stop()
    current.capture = null
  }, [])

  const cancel = useCallback(() => {
    const current = session.current
    session.current = null
    if (current) {
      current.cancelled = true
      halt(current)
    }
  }, [halt])

  const start = useCallback(async (): Promise<MicError | null> => {
    if (session.current) {
      return null
    }
    if (!canCapture()) {
      return micErrorOf('unsupported')
    }

    const current: Session = { capture: null, recording: null, cancelled: false }
    session.current = current

    try {
      const capture = await startCapture((channels) => {
        const recording = current.recording
        if (!recording || recording.full()) {
          return
        }
        if (recording.append(channels)) {
          halt(current)
          onCap.current?.()
        }
      })
      if (current.cancelled) {
        capture.stop()
        return null
      }
      current.recording = createRecording({ sampleRate: capture.sampleRate, capMs })
      current.capture = capture
      return null
    } catch (cause) {
      if (session.current !== current) {
        return null
      }
      session.current = null
      return micError(cause)
    }
  }, [capMs, halt])

  const stop = useCallback(async (): Promise<Float32Array | null> => {
    const current = session.current
    session.current = null
    if (!current) {
      return null
    }
    await current.capture?.flush()
    halt(current)
    current.cancelled = true
    return current.recording?.toPcm() ?? null
  }, [halt])

  const readLevel = useCallback(() => session.current?.capture?.readLevel() ?? 0, [])

  useEffect(
    () => () => {
      const current = session.current
      session.current = null
      if (current) {
        current.cancelled = true
        current.capture?.stop()
      }
    },
    [],
  )

  return { start, stop, cancel, readLevel }
}
