import type { NoteScopeChoice, PendingTeachingNote, TeachingNote } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { useState } from 'react'

import { chooseTeachingNoteScope } from '../../lib/teaching-policy'
import { noteText } from '../../lib/teaching-text'
import { TeachingCue } from './teaching-cue'

const CHOICE_LABELS: Record<NoteScopeChoice, string> = {
  chat: 'This chat',
  project: 'This Project',
  all: 'All chats',
}

function PendingNoteCue({
  chatId,
  note,
  onChosen,
}: {
  chatId?: string
  note: PendingTeachingNote
  onChosen: (note: TeachingNote) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const asking = !note.undone && chatId !== undefined

  const choose = (scope: NoteScopeChoice): void => {
    if (chatId === undefined) return
    setBusy(true)
    setError(undefined)
    chooseTeachingNoteScope(chatId, note.id, scope)
      .then(onChosen)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
      .finally(() => setBusy(false))
  }

  return (
    <TeachingCue
      role="status"
      label="Noted"
      {...(asking
        ? {
            action: note.choices.map((choice) => (
              <Button
                key={choice}
                type="button"
                variant="ghost"
                size="xs"
                disabled={busy}
                aria-busy={busy}
                onClick={() => choose(choice)}
              >
                {CHOICE_LABELS[choice]}
              </Button>
            )),
          }
        : {})}
      {...(error === undefined
        ? {}
        : {
            footer: (
              <p role="status" className="text-destructive">
                Couldn't save: {error}
              </p>
            ),
          })}
    >
      <span>
        Noted · {noteText(note)}
        {note.undone ? ' · Undone' : asking ? ' · Where should this apply?' : ''}
      </span>
    </TeachingCue>
  )
}

function NotedCue({
  chatId,
  note,
  onUndo,
  onChosen,
}: {
  chatId?: string
  note: TeachingNote
  onUndo?: (noteId: string) => unknown
  onChosen?: () => unknown
}) {
  const [chosen, setChosen] = useState<TeachingNote | undefined>(undefined)
  const current = note.kind === 'pending' && chosen !== undefined ? chosen : note
  if (current.kind === 'pending') {
    const handleChosen = (next: TeachingNote): void => {
      setChosen(next)
      onChosen?.()
    }
    return <PendingNoteCue chatId={chatId} note={current} onChosen={handleChosen} />
  }
  const disclose = current.kind !== 'override' && current.disclosure && !current.undone
  return (
    <TeachingCue
      role="status"
      label="Noted"
      {...(current.undone || onUndo === undefined ? {} : { undo: () => onUndo(current.id) })}
      {...(disclose
        ? {
            footer: (
              <span>
                Your Learner profile goes to your selected provider account with every turn. Review
                or pause it in Settings › Teaching.
              </span>
            ),
          }
        : {})}
    >
      <span>
        Noted · {noteText(current)}
        {current.undone ? ' · Undone' : ''}
      </span>
    </TeachingCue>
  )
}

export { NotedCue }
