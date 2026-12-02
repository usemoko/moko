import type { FocusAttemptInspect } from '@moko/agent-contract/focus'
import type { ReactNode } from 'react'

interface FocusAttemptInspectViewProps {
  attempt: FocusAttemptInspect
  originProjectLabel?: string | undefined
}

function Block({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-ui font-medium">{heading}</p>
      {children}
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

function CorrectionList({ corrections }: { corrections: FocusAttemptInspect['corrections'] }) {
  if (corrections.length === 0) {
    return
  }
  return (
    <Block heading="Corrections">
      <ul className="flex flex-col gap-1">
        {corrections.map((correction) => (
          <li key={correction.id} className="text-body whitespace-pre-wrap">
            {correction.text}
          </li>
        ))}
      </ul>
    </Block>
  )
}

function FocusAttemptInspectView({ attempt, originProjectLabel }: FocusAttemptInspectViewProps) {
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
          <p className="text-body whitespace-pre-wrap">{attempt.feedback.text}</p>
        </Block>
      ) : null}
      <CorrectionList corrections={attempt.corrections} />
    </div>
  )
}

export { FocusAttemptInspectView }
