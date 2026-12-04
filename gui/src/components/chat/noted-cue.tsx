import type { TeachingNote } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'

import { noteText } from '../../lib/teaching-policy'

function NotedCue({ note, onUndo }: { note: TeachingNote; onUndo?: (noteId: string) => void }) {
  const handleUndo = (): void => onUndo?.(note.id)
  const disclose = note.kind !== 'override' && note.disclosure && !note.undone
  return (
    <div
      role="status"
      aria-label="Noted"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-meta text-muted-foreground"
    >
      <span>Noted · {noteText(note)}</span>
      {note.undone ? (
        <span>· Undone</span>
      ) : onUndo === undefined ? undefined : (
        <Button type="button" variant="ghost" size="xs" onClick={handleUndo}>
          Undo
        </Button>
      )}
      {disclose ? (
        <span className="basis-full">
          Your Learner profile goes to your selected provider account with every turn. Review or
          pause it in Settings › Teaching.
        </span>
      ) : undefined}
    </div>
  )
}

export { NotedCue }
