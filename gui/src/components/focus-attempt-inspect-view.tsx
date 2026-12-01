import type { FocusAttemptInspect } from '@moko/agent-contract/focus'

/**
 * Shared in-place attempt inspection pane.
 */

interface FocusAttemptInspectViewProps {
  attempt: FocusAttemptInspect
  originProjectLabel?: string | undefined
}

function FocusAttemptInspectView({ attempt, originProjectLabel }: FocusAttemptInspectViewProps) {
  return (
    <div
      className="mt-2 flex flex-col gap-2 rounded-md border p-3"
      data-testid="focus-attempt-inspect"
    >
      {originProjectLabel ? (
        <p className="text-sm text-muted-foreground">From project: {originProjectLabel}</p>
      ) : undefined}
      <p className="text-sm font-medium">Problem</p>
      <p className="text-sm whitespace-pre-wrap">{attempt.statement}</p>
      <p className="text-sm font-medium">Response · {attempt.classification}</p>
      <p className="text-sm whitespace-pre-wrap">{attempt.response}</p>
      {attempt.help.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Help</p>
          <ul className="flex flex-col gap-1">
            {attempt.help.map((entry) => (
              <li key={`${entry.kind}:${entry.createdAt}:${entry.text}`} className="text-sm">
                <span className="text-muted-foreground">{entry.kind}: </span>
                {entry.text}
              </li>
            ))}
          </ul>
        </div>
      ) : undefined}
      {attempt.feedback ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Feedback</p>
          <p className="text-sm whitespace-pre-wrap">{attempt.feedback.text}</p>
        </div>
      ) : undefined}
      {attempt.corrections.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Corrections</p>
          <ul className="flex flex-col gap-1">
            {attempt.corrections.map((correction) => (
              <li key={correction.id} className="text-sm whitespace-pre-wrap">
                {correction.text}
              </li>
            ))}
          </ul>
        </div>
      ) : undefined}
    </div>
  )
}

export { FocusAttemptInspectView }
