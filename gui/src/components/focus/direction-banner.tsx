import type { Project } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@moko/ui/components/item'
import { Compass } from 'lucide-react'
import { useState } from 'react'

import { dismissDirectionBanner, startDirectionPlan } from '../../lib/direction'
import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { InlineError } from '../inline-error'

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

function useSetDirection(projectId: string) {
  const { reload } = useWorkspace()
  const navigation = useAppNavigation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const start = (): void => {
    if (busy) return
    setBusy(true)
    setError(undefined)
    startDirectionPlan(projectId)
      .then(async (chat) => {
        await reload()
        const opening = chat.lastActivityAt === undefined ? { start: 'plan' as const } : {}
        await navigation.chat(chat.id, projectId, opening)
      })
      .catch((reason: unknown) => setError(messageOf(reason)))
      .finally(() => setBusy(false))
  }
  return { busy, error, start }
}

function offersDirection(project: Project): boolean {
  const waiting = project.pathProposal
  return project.graph === undefined && (waiting === undefined || !('graph' in waiting))
}

type SetDirection = ReturnType<typeof useSetDirection>

function DirectionBanner({ project, direction }: { project: Project; direction: SetDirection }) {
  const { reload } = useWorkspace()
  const [error, setError] = useState<string | undefined>(undefined)
  if (!offersDirection(project)) return
  if (project.directionBanner === 'dismissed') {
    return (
      <p className="text-meta text-muted-foreground">
        Hidden for this Project. You can still set a direction from the project menu.
      </p>
    )
  }
  const dismiss = (): void => {
    setError(undefined)
    dismissDirectionBanner(project.id)
      .then(reload)
      .catch((reason: unknown) => setError(messageOf(reason)))
  }
  return (
    <div className="flex max-w-2xl flex-col gap-2">
      <Item variant="outline" size="sm">
        <ItemMedia>
          <Compass size={16} strokeWidth={1.5} aria-hidden="true" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="text-ui">Set a direction for this Project</ItemTitle>
          <ItemDescription className="text-ui">
            Tell the tutor what you're aiming for, try 2–4 short problems, and get a suggested set
            of milestones. Change or drop it any time.
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button type="button" variant="ghost" size="sm" onClick={dismiss}>
            Not now
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={direction.busy}
            aria-busy={direction.busy}
            onClick={direction.start}
          >
            Set a direction
          </Button>
        </ItemActions>
      </Item>
      {error === undefined ? undefined : <InlineError message={error} />}
    </div>
  )
}

export { DirectionBanner, offersDirection, useSetDirection }
export type { SetDirection }
