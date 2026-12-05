import type { TeachingNote } from '@moko/agent-contract'

import { noteText } from '../../lib/teaching-text'
import { TeachingCue } from './teaching-cue'

function NotedCue({ note, onUndo }: { note: TeachingNote; onUndo?: (noteId: string) => unknown }) {
  const disclose = note.kind !== 'override' && note.disclosure && !note.undone
  return (
    <TeachingCue
      role="status"
      label="Noted"
      {...(note.undone || onUndo === undefined ? {} : { undo: () => onUndo(note.id) })}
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
        Noted · {noteText(note)}
        {note.undone ? ' · Undone' : ''}
      </span>
    </TeachingCue>
  )
}

export { NotedCue }
