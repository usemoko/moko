import type { FocusAttemptInspect } from '@moko/agent-contract/focus'
import { Markdown } from '@moko/ui/components/markdown'
import type { ReactNode } from 'react'

import { useAppNavigation } from '../lib/navigation'
import { openExternal } from '../lib/open-external'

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

function CorrectionList({
  corrections,
  onNavigate,
}: {
  corrections: FocusAttemptInspect['corrections']
  onNavigate: (path: string) => void | Promise<void>
}) {
  if (corrections.length === 0) {
    return
  }
  return (
    <Block heading="Corrections">
      <ul className="flex flex-col gap-1">
        {corrections.map((correction) => (
          <li key={correction.id} className="text-body">
            <Markdown
              className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
              text={correction.text}
              onNavigate={onNavigate}
              onOpenExternal={openExternal}
            />
          </li>
        ))}
      </ul>
    </Block>
  )
}

function FocusAttemptInspectView({ attempt, originProjectLabel }: FocusAttemptInspectViewProps) {
  const navigation = useAppNavigation()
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
          <Markdown
            text={attempt.feedback.text}
            onNavigate={navigation.path}
            onOpenExternal={openExternal}
          />
        </Block>
      ) : null}
      <CorrectionList corrections={attempt.corrections} onNavigate={navigation.path} />
    </div>
  )
}

export { FocusAttemptInspectView }
