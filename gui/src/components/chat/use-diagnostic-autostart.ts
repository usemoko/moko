import type { Project } from '@moko/agent-contract'
import { useEffect, useRef } from 'react'

import type { ChatSession } from './use-chat-session'

const MAX_AUTOSTARTS = 6

export function useDiagnosticAutostart(session: ChatSession, project: Project | undefined): void {
  const { state, busy, confirming, canUseProvider, sendAction } = session
  const chatId = state.selected?.chat.id
  const plan = project?.directionPlan
  const next = plan?.diagnostic?.next
  const items = plan?.diagnostic?.items ?? 0
  const started = useRef({ chatId, keys: new Set<string>() })
  if (started.current.chatId !== chatId) started.current = { chatId, keys: new Set() }
  const ready =
    chatId !== undefined &&
    plan?.chatId === chatId &&
    plan.stage === 'diagnostic' &&
    next !== undefined &&
    !busy &&
    !confirming &&
    canUseProvider &&
    state.turnError === undefined &&
    state.groundingPrompt === undefined

  useEffect(() => {
    if (!ready || next === undefined) return
    const { keys } = started.current
    const key = `${items}:${next}`
    if (keys.has(key) || keys.size >= MAX_AUTOSTARTS) return
    keys.add(key)
    sendAction(next === 'draft' ? 'plan' : next)
  }, [ready, items, next, sendAction])
}
