import { Button } from '@moko/ui/components/button'
import { ButtonGroup, ButtonGroupSeparator } from '@moko/ui/components/button-group'
import { Progress } from '@moko/ui/components/progress'
import { Spinner } from '@moko/ui/components/spinner'
import { ArrowUp, Mic, Square, X } from 'lucide-react'
import { useEffect, useRef } from 'react'

import type { VoiceInputState } from '../../lib/voice/voice-input'
import { ComposerTray } from '../composer/composer-tray'
import { VOICE_SHORTCUT } from './voice-shortcut'
import { Waveform } from './waveform'

export function isCapturing(state: VoiceInputState): boolean {
  return state.phase === 'starting' || state.phase === 'recording' || state.phase === 'transcribing'
}

export function MicButton({ disabled, onToggle }: { disabled: boolean; onToggle: () => void }) {
  return (
    <Button
      type="button"
      size="icon-lg"
      variant="ghost"
      className="rounded-full"
      aria-label={`Voice input (${VOICE_SHORTCUT})`}
      title={`Voice input (${VOICE_SHORTCUT})`}
      disabled={disabled}
      onClick={onToggle}
    >
      <Mic className="size-5" strokeWidth={1.5} aria-hidden="true" />
    </Button>
  )
}

export function VoicePill({
  state,
  sendDisabled,
  onStop,
  onSend,
}: {
  state: VoiceInputState
  sendDisabled: boolean
  onStop: () => void
  onSend: () => void
}) {
  const stopButton = useRef<HTMLButtonElement>(null)
  const recording = state.phase === 'recording'
  useEffect(() => {
    const active = document.activeElement
    if (
      !active ||
      active === document.body ||
      active.closest('form') === stopButton.current?.form
    ) {
      stopButton.current?.focus()
    }
  }, [])
  return (
    <ButtonGroup className="rounded-full bg-secondary" aria-label="Voice recording">
      <Button
        ref={stopButton}
        type="button"
        size="icon-lg"
        className="rounded-l-full disabled:opacity-100"
        aria-label="Stop and insert transcript"
        title="Stop and insert transcript"
        disabled={state.phase === 'transcribing'}
        onClick={onStop}
      >
        <Square className="size-3.5 fill-current" aria-hidden="true" />
      </Button>
      <ButtonGroupSeparator className="my-2" />
      <Button
        type="button"
        size="icon-lg"
        className="rounded-r-full disabled:text-muted-foreground disabled:opacity-100"
        aria-label="Stop and send"
        title={sendDisabled ? 'Wait for the reply to finish' : 'Stop and send'}
        disabled={!recording || sendDisabled}
        onClick={onSend}
      >
        <ArrowUp className="size-5" strokeWidth={2} aria-hidden="true" />
      </Button>
    </ButtonGroup>
  )
}

export function VoiceCapture({
  state,
  readLevel,
}: {
  state: VoiceInputState
  readLevel: () => number
}) {
  if (state.phase === 'transcribing') {
    return (
      <div
        className="flex min-h-14 items-center justify-center gap-2 px-2 text-ui text-muted-foreground"
        aria-busy="true"
        aria-live="polite"
      >
        <Spinner aria-hidden="true" className="motion-reduce:animate-none" />
        Transcribing…
      </div>
    )
  }
  return (
    <div className="flex min-h-14 items-center px-2">
      <Waveform
        readLevel={readLevel}
        label={state.phase === 'starting' ? 'Starting the microphone' : 'Recording'}
        className="justify-center"
      />
    </div>
  )
}

export function hasVoiceTray(state: VoiceInputState): boolean {
  return state.phase === 'preparing' || state.phase === 'downloading' || state.phase === 'error'
}

function trayLabel(state: VoiceInputState): string {
  if (state.phase === 'preparing') return 'Getting voice input ready…'
  if (state.phase !== 'downloading') return ''
  return state.stage === 'verifying' ? `Checking ${state.name}…` : `Downloading ${state.name}`
}

function VoiceTrayBody({
  state,
  onRetry,
  onDismiss,
  onCancel,
}: {
  state: VoiceInputState
  onRetry: () => void
  onDismiss: () => void
  onCancel: () => void
}) {
  if (state.phase === 'error') {
    return (
      <div className="flex items-center gap-2" role="alert">
        <span className="min-w-0 flex-1 px-3 py-1.5 text-ui text-destructive">{state.message}</span>
        <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
          Try again
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Dismiss voice error"
          onClick={onDismiss}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    )
  }
  const label = trayLabel(state)
  const downloading = state.phase === 'downloading' && state.stage === 'downloading'
  return (
    <div className="flex items-center gap-2" aria-busy="true">
      <div className="flex min-w-0 flex-1 flex-col gap-2 px-3 py-1.5">
        <div className="flex items-center gap-3 text-ui text-muted-foreground">
          <Spinner aria-hidden="true" className="shrink-0 motion-reduce:animate-none" />
          <output className="min-w-0 flex-1 truncate" title={label}>
            {label}
          </output>
          {downloading && (
            <span className="shrink-0 tabular-nums">{Math.round(state.fraction * 100)}%</span>
          )}
        </div>
        {downloading && <Progress value={state.fraction * 100} aria-label={label} />}
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  )
}

export function VoiceTray(props: {
  state: VoiceInputState
  onRetry: () => void
  onDismiss: () => void
  onCancel: () => void
}) {
  return (
    <ComposerTray open={hasVoiceTray(props.state)} name="voice" label="Voice input">
      <VoiceTrayBody {...props} />
    </ComposerTray>
  )
}
