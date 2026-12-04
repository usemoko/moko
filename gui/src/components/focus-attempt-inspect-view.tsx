import type { AttemptOutcome } from '@moko/agent-contract'
import type { FocusAttemptInspect } from '@moko/agent-contract/focus'
import { Badge } from '@moko/ui/components/badge'
import { Markdown } from '@moko/ui/components/markdown'
import { useId } from 'react'
import type { ReactNode } from 'react'

import { useAppNavigation } from '../lib/navigation'
import { openExternal } from '../lib/open-external'

interface FocusAttemptInspectViewProps {
  attempt: FocusAttemptInspect
  originProjectLabel?: string | undefined
}

const OUTCOME_LABELS: Record<AttemptOutcome, string> = {
  solved: 'Solved',
  partial: 'Partial',
  not_yet: 'Not yet',
}

function Block({ heading, children }: { heading: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <div className="flex flex-col gap-1" role="group" aria-labelledby={headingId}>
      <p id={headingId} className="text-ui font-medium">
        {heading}
      </p>
      {children}
    </div>
  )
}

function Assessment({
  outcome,
  misconception,
  amended = false,
}: {
  outcome?: AttemptOutcome | undefined
  misconception?: string | undefined
  amended?: boolean
}) {
  if (outcome === undefined && misconception === undefined) {
    return
  }
  return (
    <div className="flex flex-col items-start gap-1">
      {outcome !== undefined ? (
        <Badge variant="outline">
          {amended ? 'Outcome amended' : 'Outcome'}: {OUTCOME_LABELS[outcome]}
        </Badge>
      ) : null}
      {misconception !== undefined ? (
        <p className="text-meta">
          {amended ? 'Misconception amended' : 'Misconception'}: {misconception}
        </p>
      ) : null}
    </div>
  )
}

function HelpList({ help }: { help: FocusAttemptInspect['help'] }) {
  if (help.length === 0) {
    return
  }
  return (
    <Block heading="Help">
      <ul className="flex flex-col gap-1">
        {help.map((entry) => (
          <li key={`${entry.kind}:${entry.createdAt}:${entry.text}`} className="text-body">
            <span className="text-meta">{entry.kind}: </span>
            {entry.text}
          </li>
        ))}
      </ul>
    </Block>
  )
}

function CorrectionList({
  corrections,
  linkCallbacks,
}: {
  corrections: FocusAttemptInspect['corrections']
  linkCallbacks: {
    navigate: (path: string) => void | Promise<void>
    openExternal: typeof openExternal
  }
}) {
  if (corrections.length === 0) {
    return
  }
  return (
    <Block heading="Corrections">
      <ul className="flex flex-col gap-1">
        {corrections.map((correction) => (
          <li key={correction.id} className="text-body flex flex-col gap-1">
            <Markdown
              className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
              text={correction.text}
              linkCallbacks={linkCallbacks}
            />
            <Assessment
              outcome={correction.outcome}
              misconception={correction.misconception}
              amended
            />
          </li>
        ))}
      </ul>
    </Block>
  )
}

function FocusAttemptInspectView({ attempt, originProjectLabel }: FocusAttemptInspectViewProps) {
  const navigation = useAppNavigation()
  const markdownLinks = { navigate: navigation.path, openExternal }
  return (
    <div className="flex flex-col gap-4" data-testid="focus-attempt-inspect">
      {originProjectLabel ? <p className="text-meta">From project: {originProjectLabel}</p> : null}
      <Block heading="Problem">
        <p className="text-body whitespace-pre-wrap">{attempt.statement}</p>
      </Block>
      <Block heading={`Response · ${attempt.classification}`}>
        <p className="text-body whitespace-pre-wrap">{attempt.response}</p>
      </Block>
      <HelpList help={attempt.help} />
      {attempt.feedback ? (
        <Block heading="Feedback">
          <Markdown text={attempt.feedback.text} linkCallbacks={markdownLinks} />
          <Assessment
            outcome={attempt.feedback.outcome}
            misconception={attempt.feedback.misconception}
          />
        </Block>
      ) : null}
      <CorrectionList corrections={attempt.corrections} linkCallbacks={markdownLinks} />
    </div>
  )
}

export { FocusAttemptInspectView }
