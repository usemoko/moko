import { Button } from '@moko/ui/components/button'
import { SlidersHorizontal } from 'lucide-react'
import { Fragment, useState } from 'react'

import { undoAdaptation } from '../../lib/chat'
import type { AdaptationNoteData } from '../../lib/chat'
import { levelPhrase } from '../../lib/teaching-text'
import { TeachingCue } from './teaching-cue'

const REASONS: Record<AdaptationNoteData['reason'], string> = {
  'sticking-point': 'at least 2 of your last 3 attempts were partial or not yet',
  demonstrated: 'your last 2 attempts were solved independently',
  correction: 'a correction changed the evidence',
}

function conceptName(tag: string): string {
  return tag.replaceAll('-', ' ')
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

function AttemptLinks({
  attemptIds,
  onInspect,
}: {
  attemptIds: readonly string[]
  onInspect: (attemptId: string, ordinal: number) => void
}) {
  return (
    <>
      {' ('}
      {attemptIds.map((attemptId, index) => (
        <Fragment key={attemptId}>
          {index === 0 ? '' : ', '}
          <Button
            type="button"
            variant="link"
            size="xs"
            className="h-auto p-0 text-xs font-normal"
            aria-label={`Inspect attempt ${index + 1}`}
            onClick={() => onInspect(attemptId, index + 1)}
          >
            attempt {index + 1}
          </Button>
        </Fragment>
      ))}
      {')'}
    </>
  )
}

function AdaptationNoteView({
  chatId,
  note,
  onInspectAttempt,
}: {
  chatId?: string
  note: AdaptationNoteData
  onInspectAttempt?: (attemptId: string, ordinal: number) => void
}) {
  const [current, setCurrent] = useState(note)
  const undo =
    current.undone || chatId === undefined
      ? undefined
      : () => undoAdaptation(chatId, current.id).then(setCurrent)

  return (
    <TeachingCue
      role="note"
      label="Teaching adapted"
      muted
      icon={<SlidersHorizontal aria-hidden="true" className="size-3.5 text-muted-foreground" />}
      {...(undo === undefined ? {} : { undo })}
    >
      <p className="text-foreground">
        {changeSentence(current)}, because of {attemptCount(current.attemptIds.length)}
        {onInspectAttempt === undefined ? undefined : (
          <AttemptLinks attemptIds={current.attemptIds} onInspect={onInspectAttempt} />
        )}
        : {REASONS[current.reason]}.{current.undone ? <> {undoneSentence(current)}</> : undefined}
      </p>
    </TeachingCue>
  )
}

export { AdaptationNoteView }
