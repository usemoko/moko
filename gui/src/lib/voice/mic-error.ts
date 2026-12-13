export type MicErrorKind = 'denied' | 'no-device' | 'busy' | 'unsupported' | 'failed'

export type MicError = { kind: MicErrorKind; message: string }

const MESSAGES: Record<MicErrorKind, string> = {
  denied:
    'Microphone access is blocked. Allow moko to use the microphone in your system settings, then try again.',
  'no-device': 'No microphone found. Plug one in or pick an input device in your system settings.',
  busy: 'The microphone is in use by another app or could not be opened.',
  unsupported: 'This window can’t record audio.',
  failed: 'Recording stopped unexpectedly.',
}

const KINDS: Record<string, MicErrorKind> = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  PermissionDeniedError: 'denied',
  NotFoundError: 'no-device',
  OverconstrainedError: 'no-device',
  DevicesNotFoundError: 'no-device',
  NotReadableError: 'busy',
  TrackStartError: 'busy',
}

export function micErrorOf(kind: MicErrorKind): MicError {
  return { kind, message: MESSAGES[kind] }
}

export function micError(error: unknown): MicError {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  return micErrorOf(KINDS[name] ?? 'failed')
}
