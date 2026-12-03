import { isSelectedAccount } from './chat/grounding'
import { DecisionCard } from './decision-card'
import { groundingDecisionCopy } from './grounding-rows'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'
import type { ProjectFocusReuseConfirmation } from './use-project-focus-recap'

interface ProjectReuseDecisionProps {
  payload: ProjectFocusReuseConfirmation
  confirming: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ProjectReuseDecision({
  payload,
  confirming,
  onConfirm,
  onCancel,
}: ProjectReuseDecisionProps) {
  const auth = useAgentAuthSnapshot()
  const copy = groundingDecisionCopy(payload)
  const matches = isSelectedAccount(auth, payload)
  return (
    <div role="region" aria-label="Reuse confirmation">
      <DecisionCard
        title={copy.title}
        rows={copy.rows}
        note={copy.note}
        primary={{
          label: 'Confirm and refresh Focus',
          onClick: onConfirm,
          disabled: confirming || !matches,
          disabledReason: matches ? undefined : `Switch back to ${payload.recipient} to confirm`,
        }}
        secondary={{ label: 'Cancel refresh', onClick: onCancel, disabled: confirming }}
      />
    </div>
  )
}
