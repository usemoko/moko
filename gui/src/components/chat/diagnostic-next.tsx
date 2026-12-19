import type { DiagnosticNext as Next, Project } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'

function label(next: Next, items: number): string {
  if (next === 'draft') return 'Draft the direction'
  if (next === 'prediction-check') return 'Next: predict what some code prints'
  return items === 0 ? 'Try the first problem' : 'Next problem'
}

export function DiagnosticNext({
  project,
  chatId,
  busy,
  onAction,
}: {
  project: Project
  chatId: string
  busy: boolean
  onAction: (action: 'practice' | 'prediction-check' | 'plan') => void
}) {
  const plan = project.directionPlan
  const next = plan?.diagnostic?.next
  if (plan?.chatId !== chatId || plan.stage !== 'diagnostic' || next === undefined) return
  return (
    <Button
      type="button"
      variant="secondary"
      size="xs"
      disabled={busy}
      onClick={() => onAction(next === 'draft' ? 'plan' : next)}
    >
      {label(next, plan.diagnostic?.items ?? 0)}
    </Button>
  )
}
