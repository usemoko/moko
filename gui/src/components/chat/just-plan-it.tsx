import type { Project } from '@moko/agent-contract'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { useState } from 'react'

import { justPlanIt } from '../../lib/direction'
import { useWorkspace } from '../../lib/workspace'
import { LoadingIndicator } from '../loading-indicator'

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

export function JustPlanIt({
  project,
  chatId,
  streaming,
}: {
  project: Project
  chatId: string
  streaming: boolean
}) {
  const { reload } = useWorkspace()
  const [drafting, setDrafting] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const plan = project.directionPlan
  if (plan === undefined || plan.chatId !== chatId) return
  if (plan.stage === 'proposed') return
  if (plan.diagnostic?.next === 'draft') return

  const draft = (): void => {
    setDrafting(true)
    setError(undefined)
    justPlanIt(project.id, chatId)
      .catch((reason: unknown) => setError(messageOf(reason)))
      .finally(() => {
        setDrafting(false)
        void reload()
      })
  }

  if (drafting) {
    return (
      <LoadingIndicator
        label="Drafting a direction…"
        className="self-start text-ui text-muted-foreground"
      />
    )
  }
  const failure = error ?? plan.error
  if (failure !== undefined && !streaming) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-ui">
        <span className="text-destructive">Couldn't draft a direction: {failure}</span>
        <Button type="button" variant="ghost" size="xs" onClick={draft}>
          Try again
        </Button>
      </div>
    )
  }
  return (
    <Badge
      variant="outline"
      render={<button type="button" disabled={streaming} onClick={draft} />}
      className="cursor-pointer self-start"
    >
      Just plan it
    </Badge>
  )
}
