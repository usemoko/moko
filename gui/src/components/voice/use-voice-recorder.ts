import { useCallback, useEffect, useRef, useState } from 'react'

import { canCapture, startCapture } from '../../lib/voice/capture'
import type { Capture } from '../../lib/voice/capture'
import { micError, micErrorOf } from '../../lib/voice/mic-error'
import type { MicError } from '../../lib/voice/mic-error'
import { RECORDING_CAP_MS, createRecording } from '../../lib/voice/recording'
import type { Recording } from '../../lib/voice/recording'

export type VoiceRecorderStatus = 'idle' | 'starting' | 'recording' | 'capped' | 'error'

export interface VoiceRecorderOptions {
  capMs?: number
  onCap?: () => void
}

export interface VoiceRecorder {
  status: VoiceRecorderStatus
  error: MicError | null
  elapsedMs: number
  capMs: number
  start: () => Promise<void>
  stop: () => Float32Array | null
  cancel: () => void
  readLevel: () => number
}

const ELAPSED_TICK_MS = 250

type Session = { capture: Capture | null; recording: Recording | null; cancelled: boolean }

export function useVoiceRecorder(options: VoiceRecorderOptions = {}): VoiceRecorder {
  const capMs = options.capMs ?? RECORDING_CAP_MS
  const [status, setStatus] = useState<VoiceRecorderStatus>('idle')
  const [error, setError] = useState<MicError | null>(null)
  const [elapsedMs, setElapsedMs] = useState(0)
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
    setStatus('idle')
    setElapsedMs(0)
  }, [halt])

  const start = useCallback(async () => {
    if (session.current) {
      return
    }
    setError(null)
    setElapsedMs(0)
    if (!canCapture()) {
      setError(micErrorOf('unsupported'))
      setStatus('error')
      return
    }

    const current: Session = { capture: null, recording: null, cancelled: false }
    session.current = current
    setStatus('starting')

    try {
      const capture = await startCapture((channels) => {
        const recording = current.recording
        if (!recording || recording.full()) {
          return
        }
        if (recording.append(channels)) {
          halt(current)
          setElapsedMs(recording.elapsedMs())
          setStatus('capped')
          onCap.current?.()
        }
      })
      if (current.cancelled) {
        capture.stop()
        return
      }
      current.recording = createRecording({ sampleRate: capture.sampleRate, capMs })
      current.capture = capture
      setStatus('recording')
    } catch (cause) {
      if (session.current === current) {
        session.current = null
        setError(micError(cause))
        setStatus('error')
      }
    }
  }, [capMs, halt])

  const stop = useCallback((): Float32Array | null => {
    const current = session.current
    session.current = null
    if (!current) {
      return null
    }
    halt(current)
    current.cancelled = true
    setStatus('idle')
    setElapsedMs(0)
    return current.recording?.toPcm() ?? null
  }, [halt])

  const readLevel = useCallback(() => session.current?.capture?.readLevel() ?? 0, [])

  useEffect(() => {
    if (status !== 'recording') {
      return
    }
    const id = window.setInterval(() => {
      const recording = session.current?.recording
      if (recording) {
        setElapsedMs(recording.elapsedMs())
      }
    }, ELAPSED_TICK_MS)
    return () => window.clearInterval(id)
  }, [status])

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

  return { status, error, elapsedMs, capMs, start, stop, cancel, readLevel }
}
