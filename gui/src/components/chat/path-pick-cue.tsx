import type { PathPickNote } from '@moko/agent-contract'

import { TeachingCue } from './teaching-cue'

function PathPickCue({
  pick,
  onUndo,
}: {
  pick: PathPickNote
  onUndo?: (pickId: string) => unknown
}) {
  return (
    <TeachingCue
      role="status"
      label="Suggested next"
      {...(pick.undone || onUndo === undefined ? {} : { undo: () => onUndo(pick.id) })}
    >
      <span>
        Suggested next: {pick.outcome}
        {pick.undone ? ' · Undone' : ''}
      </span>
    </TeachingCue>
  )
}

export { PathPickCue }
