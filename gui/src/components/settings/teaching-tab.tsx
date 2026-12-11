import type { TeachingConstitutionSummary } from '@moko/agent-contract'
import { Spinner } from '@moko/ui/components/spinner'
import { useEffect, useId, useState } from 'react'

import { agentClient, readJson } from '../../lib/agent-client'
import { ProfileSection } from './profile-section'
import { SettingsSection } from './settings-section'

type SummaryState =
  | { status: 'loading' }
  | { status: 'ready'; summary: TeachingConstitutionSummary }
  | { status: 'error'; message: string }

export function TeachingTab() {
  const [state, setState] = useState<SummaryState>({ status: 'loading' })
  useEffect(() => {
    let active = true
    readJson(agentClient.teaching.constitution.$get())
      .then((summary) => {
        if (active) setState({ status: 'ready', summary })
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="flex flex-col gap-8">
      <ProfileSection />
      <ConstitutionSummary state={state} />
    </div>
  )
}

function PrincipleList({
  id,
  label,
  principles,
}: {
  id: string
  label: string
  principles: readonly { text: string }[]
}) {
  if (principles.length === 0) return undefined
  return (
    <div className="flex flex-col gap-2">
      <p id={id} className="text-meta text-muted-foreground">
        {label}
      </p>
      <ul aria-labelledby={id} className="flex flex-col gap-2.5">
        {principles.map((principle) => (
          <li key={principle.text} className="flex gap-2.5 text-ui">
            <span
              aria-hidden
              className="mt-[0.55em] size-1 shrink-0 rounded-full bg-muted-foreground/60"
            />
            {principle.text}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ConstitutionSummary({ state }: { state: SummaryState }) {
  const fixedId = useId()
  const waivableId = useId()
  return (
    <SettingsSection
      title="How Moko always teaches"
      description="The same rules in every Project and chat."
    >
      {state.status === 'loading' && <Spinner aria-label="Loading teaching principles" />}
      {state.status === 'error' && (
        <p role="alert" className="text-ui text-destructive">
          {state.message}
        </p>
      )}
      {state.status === 'ready' && (
        <div className="flex flex-col gap-6 rounded-lg border bg-card px-4 py-4">
          <PrincipleList
            id={fixedId}
            label="Always"
            principles={state.summary.principles.filter((principle) => !principle.waivable)}
          />
          <PrincipleList
            id={waivableId}
            label="By default. Ask in a chat to set one aside."
            principles={state.summary.principles.filter((principle) => principle.waivable)}
          />
        </div>
      )}
    </SettingsSection>
  )
}
