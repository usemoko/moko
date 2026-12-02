import type { PracticeProblem } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@moko/ui/components/collapsible'
import { ChevronDown } from 'lucide-react'

import { attemptLabel, getHelpEvents } from './practice-status'

export function ProblemSection({ problem }: { problem: PracticeProblem }) {
  const help = getHelpEvents(problem)
  return (
    <section aria-label="Problem" className="flex min-w-0 flex-col gap-4">
      <p className="practice-problem text-title whitespace-pre-wrap">{problem.statement}</p>
      {help.length > 0 ? (
        <section className="space-y-2" aria-label="Help so far">
          <h3 className="text-heading">Help so far</h3>
          <ul className="space-y-2">
            {help.map((event, index) => (
              <li key={`${event.kind}-${event.createdAt}-${index}`}>
                <Badge
                  variant="outline"
                  className={event.kind === 'hint' ? 'border-warning/50 bg-warning/10' : undefined}
                >
                  {event.kind === 'hint' ? 'Hint' : 'Clarification'}
                </Badge>
                <p className="mt-1 whitespace-pre-wrap">{event.text}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : undefined}
    </section>
  )
}

export function SolutionSection({ solution }: { solution: string }) {
  return (
    <Collapsible defaultOpen render={<section aria-label="Solution" className="mt-4" />}>
      <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" />}>
        <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
        Solution
      </CollapsibleTrigger>
      <CollapsibleContent>
        <p className="mt-2 whitespace-pre-wrap">{solution}</p>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function FeedbackPane({
  problem,
  busy,
  onStart,
  onBack,
}: {
  problem: PracticeProblem
  busy: boolean
  onStart: () => void
  onBack: () => void
}) {
  const label = attemptLabel(problem)
  return (
    <section aria-label="Feedback" className="flex min-w-0 flex-col gap-3">
      <h2 className="text-heading">Feedback</h2>
      <p>
        {label ??
          (problem.status === 'revealed'
            ? 'Solution revealed. This cannot count as an independent attempt.'
            : 'Attempt recorded.')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={onStart}>
          Try a fresh problem
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>
          Back to chat
        </Button>
      </div>
    </section>
  )
}
