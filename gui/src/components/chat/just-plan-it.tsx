import type { Project } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Sparkles } from 'lucide-react'

import type { ChatSession } from './use-chat-session'

export function JustPlanIt({
  project,
  chatId,
  session,
}: {
  project: Project
  chatId: string
  session: ChatSession
}) {
  const plan = project.directionPlan
  if (plan === undefined || plan.chatId !== chatId) return
  if (plan.stage === 'questions' || plan.stage === 'proposed' || plan.stage === 'ended') return
  if (plan.diagnostic?.next === 'draft') return

  const disabled = session.busy || !session.canUseProvider
  const draft = (): void => session.sendAction('plan')

  if (plan.error !== undefined) {
    if (session.state.streaming) return
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-ui">
        <span className="text-destructive">Couldn't draft a direction: {plan.error}</span>
        <Button type="button" variant="ghost" size="xs" disabled={disabled} onClick={draft}>
          Try again
        </Button>
      </div>
    )
  }
  if (plan.stage === 'draft') return
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="ml-auto"
      disabled={disabled}
      onClick={draft}
    >
      <Sparkles data-icon="inline-start" aria-hidden="true" />
      Just plan it
    </Button>
  )
}
