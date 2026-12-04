import { Button } from '@moko/ui/components/button'
import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'

import { undoAdaptation } from '../../lib/chat'
import type { AdaptationNoteData } from '../../lib/chat'

const LEVEL_PHRASES: Record<string, string> = {
  worked_example: 'worked examples',
  completion: 'completion problems',
  guided_problem: 'guided problems',
  independent_problem: 'independent problems',
  worked_step: 'a worked step',
  method: 'the method',
  nudge: 'a nudge',
}

const REASONS: Record<AdaptationNoteData['reason'], string> = {
  'sticking-point': 'at least 2 of your last 3 attempts were partial or not yet',
  demonstrated: 'your last 2 attempts were solved independently',
  correction: 'a correction changed the evidence',
}

function conceptName(tag: string): string {
  return tag.replaceAll('-', ' ')
}

function levelPhrase(level: string): string {
  return LEVEL_PHRASES[level] ?? level.replaceAll('_', ' ')
}

function changeSentence(note: AdaptationNoteData): string {
  const concept = conceptName(note.tag)
  return note.dial === 'hint_start'
    ? `Hints on ${concept} will start with ${levelPhrase(note.to)}`
    : `Problems on ${concept} will be ${levelPhrase(note.to)}`
}

function undoneSentence(note: AdaptationNoteData): string {
  const subject = note.dial === 'hint_start' ? 'Hints' : 'Problems'
  return `Undone. ${subject} on ${conceptName(note.tag)} stay at ${levelPhrase(note.from)}, and Moko won't change this again.`
}

function attemptCount(count: number): string {
  return count === 1 ? 'this attempt' : `these ${count} attempts`
}

function AdaptationNoteView({ chatId, note }: { chatId?: string; note: AdaptationNoteData }) {
  const [current, setCurrent] = useState(note)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const handleUndo = (): void => {
    if (chatId === undefined) return
    setPending(true)
    setError(undefined)
    undoAdaptation(chatId, current.id)
      .then(setCurrent)
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => setPending(false))
  }

  return (
    <div
      role="note"
      aria-label="Teaching adapted"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-muted/50 px-3 py-2 text-meta"
    >
      <SlidersHorizontal aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1">
        {changeSentence(current)}, because of {attemptCount(current.attemptIds.length)}:{' '}
        {REASONS[current.reason]}.{current.undone ? <> {undoneSentence(current)}</> : undefined}
      </p>
      {current.undone || chatId === undefined ? undefined : (
        <Button
          size="xs"
          variant="ghost"
          disabled={pending}
          aria-busy={pending}
          onClick={handleUndo}
        >
          Undo
        </Button>
      )}
      {error === undefined ? undefined : (
        <p role="status" className="w-full text-destructive">
          Couldn't undo: {error}
        </p>
      )}
    </div>
  )
}

export { AdaptationNoteView }
