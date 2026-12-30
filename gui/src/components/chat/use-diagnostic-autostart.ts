import type { Project } from '@moko/agent-contract'
import { useEffect, useRef } from 'react'

import type { ChatSession } from './use-chat-session'

const MAX_AUTOSTARTS = 6

type PlanAction = 'plan' | 'practice' | 'prediction-check'

function nextAction(
  plan: NonNullable<Project['directionPlan']>,
  messages: number,
): { key: string; action: PlanAction } | undefined {
  if (plan.stage === 'questions') {
    return messages === 0 ? { key: 'open', action: 'plan' } : undefined
  }
  const next = plan.diagnostic?.next
  if (plan.stage !== 'diagnostic' || next === undefined) {
    return undefined
  }
  return {
    key: `${plan.diagnostic?.items ?? 0}:${next}`,
    action: next === 'draft' ? 'plan' : next,
  }
}

export function useDiagnosticAutostart(session: ChatSession, project: Project | undefined): void {
  const { state, busy, confirming, canUseProvider, sendAction } = session
  const chatId = state.selected?.chat.id
  const messages = state.selected?.messages.length ?? 0
  const plan = project?.directionPlan
  const step =
    plan?.chatId === chatId && plan !== undefined ? nextAction(plan, messages) : undefined
  const started = useRef<{ chatId: string | undefined; keys: Set<string> }>({
    chatId: undefined,
    keys: new Set(),
  })
  const ready =
    chatId !== undefined &&
    step !== undefined &&
    !busy &&
    !confirming &&
    canUseProvider &&
    state.turnError === undefined &&
    state.groundingPrompt === undefined

  const key = step?.key
  const action = step?.action
  useEffect(() => {
    if (!ready || key === undefined || action === undefined) {
      return
    }
    if (started.current.chatId !== chatId) {
      started.current = { chatId, keys: new Set() }
    }
    const { keys } = started.current
    if (keys.has(key) || keys.size >= MAX_AUTOSTARTS) {
      return
    }
    keys.add(key)
    sendAction(action)
  }, [ready, chatId, key, action, sendAction])
}
