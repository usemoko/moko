import { Button } from '@moko/ui/components/button'
import { useState } from 'react'

import { ClaimRow } from '../claim-row'
import { AttemptLinks } from './attempt-links'

export const PRACTICE_BLOCK_REASON = 'Leave or finish your problem first'

export interface ClaimItemProps {
  text: string
  kind: 'independent' | 'assisted' | 'uncertain'
  attemptIds: string[]
  originOf?: (attemptId: string) => string | undefined
  loadingId: string | undefined
  onOpen: (attemptId: string, ordinal: number, origin: string | undefined) => void
  onDiscuss?: () => void
  discussBlocked?: boolean
}

function BlockedDiscuss() {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label="Discuss claim"
      title={PRACTICE_BLOCK_REASON}
      disabled
    >
      Discuss
    </Button>
  )
}

export function ClaimItem({
  text,
  kind,
  attemptIds,
  originOf,
  loadingId,
  onOpen,
  onDiscuss,
  discussBlocked = false,
}: ClaimItemProps) {
  const [expanded, setExpanded] = useState(false)
  const handleToggle = (): void => setExpanded((value) => !value)
  return (
    <ClaimRow
      text={text}
      kind={kind}
      attemptCount={attemptIds.length}
      expanded={expanded}
      onToggle={handleToggle}
      onDiscuss={discussBlocked ? undefined : onDiscuss}
    >
      <AttemptLinks
        attemptIds={attemptIds}
        originOf={originOf}
        loadingId={loadingId}
        onOpen={onOpen}
        trailing={discussBlocked ? <BlockedDiscuss /> : undefined}
      />
    </ClaimRow>
  )
}
