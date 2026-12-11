import type { TeachingConstitutionSummary } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Spinner } from '@moko/ui/components/spinner'
import { useEffect, useState } from 'react'

import { agentClient, readJson } from '../../lib/agent-client'
import { ProfileSection } from './profile-section'
import { SettingsCard, SettingsRow, SettingsSection } from './settings-section'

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

function ConstitutionSummary({ state }: { state: SummaryState }) {
  return (
    <SettingsSection
      title="How Moko always teaches"
      description="These rules hold in every Project and chat. Only you can set aside the ones marked as waivable, by asking in a chat."
    >
      {state.status === 'loading' && <Spinner aria-label="Loading teaching principles" />}
      {state.status === 'error' && (
        <p role="alert" className="text-ui text-destructive">
          {state.message}
        </p>
      )}
      {state.status === 'ready' && (
        <SettingsCard>
          <ul className="flex flex-col divide-y divide-border">
            {state.summary.principles.map((principle) => (
              <li key={principle.text}>
                <SettingsRow
                  title={principle.text}
                  control={
                    principle.waivable ? (
                      <Badge variant="outline">You can waive this</Badge>
                    ) : undefined
                  }
                />
              </li>
            ))}
          </ul>
        </SettingsCard>
      )}
    </SettingsSection>
  )
}
