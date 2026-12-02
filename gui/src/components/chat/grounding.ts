import { getAgentAuthState, subscribeAgentAuth, type AgentAuthState } from '../../lib/agent-auth'
import { confirmProjectGrounding } from '../../lib/chat'
import type {
  ChatConfirmationRequiredPayload,
  ChatGroundingUnavailablePayload,
  ChatRequest,
  PracticeProblem,
} from '../../lib/chat'

export type GroundingPrompt =
  | {
      kind: 'confirmation'
      payload: ChatConfirmationRequiredPayload
      body: ChatRequest
    }
  | {
      kind: 'unavailable'
      payload: ChatGroundingUnavailablePayload
      body: ChatRequest
    }

export function needsFeedback(problem: PracticeProblem | null): boolean {
  return (
    problem !== null &&
    problem.status === 'submitted' &&
    (problem.attempt === undefined || problem.attempt.feedback == null)
  )
}

export function isFeedbackBody(body: ChatRequest): boolean {
  return 'action' in body && body.action === 'feedback'
}

export function isSelectedAccount(
  { status, selection }: AgentAuthState,
  payload: { provider: string; account: string },
): boolean {
  return (
    status === 'logged-in' &&
    selection?.provider === payload.provider &&
    selection.account === payload.account
  )
}

export interface GroundingConfirmRun {
  payload: ChatConfirmationRequiredPayload
  isStale: () => boolean
  proceed: (stillCurrent: () => boolean) => Promise<void>
  onError: (message: string) => void
}

export async function runGroundingConfirm(run: GroundingConfirmRun): Promise<void> {
  const { payload } = run
  const model = getAgentAuthState().selection?.model
  let selectionChanged = false
  const selectionMatches = (): boolean => {
    const current = getAgentAuthState()
    return isSelectedAccount(current, payload) && current.selection?.model === model
  }
  const unsubscribe = subscribeAgentAuth(() => {
    selectionChanged ||= !selectionMatches()
  })
  const stillCurrent = (): boolean => !run.isStale() && !selectionChanged && selectionMatches()
  try {
    await confirmProjectGrounding(
      payload.projectId,
      payload.provider,
      payload.account,
      payload.dataKind === 'reused-attempts' ? payload.dataKind : undefined,
    )
    if (stillCurrent()) {
      await run.proceed(stillCurrent)
    }
  } catch (err) {
    if (stillCurrent()) {
      run.onError(err instanceof Error ? err.message : String(err))
    }
  } finally {
    unsubscribe()
  }
}
