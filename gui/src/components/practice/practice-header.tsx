import type { PracticeProblem } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Kbd } from '@moko/ui/components/kbd'

import { ClassificationBadge } from '../classification-badge'
import { ScreenHeader } from '../screen-header'
import { isAssisted, statusLabel } from './practice-status'

interface PracticeHeaderProps {
  problem: PracticeProblem | null
  crumbs: { label: string; onClick?: () => void }[]
  onExit: () => void
}

function StatusPill({ problem }: { problem: PracticeProblem }) {
  const kind = isAssisted(problem) ? 'assisted' : 'independent'
  const classified = problem.attempt !== undefined || problem.status === 'active'
  return (
    <>
      {problem.attempt ? undefined : <Badge variant="outline">{statusLabel(problem.status)}</Badge>}
      {classified && (
        <span
          key={kind}
          className="motion-safe:animate-in motion-safe:fade-in duration-[var(--duration-base)]"
        >
          <ClassificationBadge kind={kind} />
        </span>
      )}
    </>
  )
}

export function PracticeHeader({ problem, crumbs, onExit }: PracticeHeaderProps) {
  return (
    <ScreenHeader
      title="Practice"
      crumbs={crumbs}
      actions={
        <>
          {problem ? <StatusPill problem={problem} /> : undefined}
          <Button type="button" variant="ghost" onClick={onExit}>
            Exit
            <Kbd aria-hidden="true">Esc</Kbd>
          </Button>
        </>
      }
    />
  )
}
