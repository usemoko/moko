import type { ChatNotedPayload } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { useState } from 'react'

import { undoProfileNote } from '../../lib/learner-profile'

const LEAD: Record<ChatNotedPayload['kind'], string> = {
  'profile-entry': 'Noted',
  'profile-evidence': 'Noted again',
  'profile-merge': 'Merged profile entries',
}

export function NotedCue({ noted }: { noted: ChatNotedPayload }) {
  const [undone, setUndone] = useState(noted.undone === true)
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const undo = async () => {
    setBusy(true)
    try {
      await undoProfileNote(noted.noteId)
      setUndone(true)
      setError(undefined)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-1 text-meta text-muted-foreground" data-testid="noted-cue">
      <div className="flex flex-wrap items-center gap-2">
        <span>
          {LEAD[noted.kind]}: {noted.text}
          {undone ? ' · Undone' : ''}
        </span>
        {!undone && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void undo()}
          >
            Undo
          </Button>
        )}
      </div>
      {noted.disclosure && !undone && (
        <p>
          Your Learner profile goes to your selected provider account with every turn. Review or
          pause it in Settings › Teaching.
        </p>
      )}
      {error !== undefined && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
