import type { PracticeAction, PracticeProblem } from '@moko/agent-contract'

export type PracticeActionHandler = (
  problemId: string,
  action: PracticeAction,
  options?: { silent?: boolean },
) => Promise<void>

export interface HelpEvent {
  kind: 'hint' | 'clarification'
  text: string
  createdAt: number
}

export function statusLabel(status: PracticeProblem['status']): string {
  switch (status) {
    case 'active':
      return 'In progress'
    case 'left':
      return 'Left · draft saved'
    case 'revealed':
      return 'Solution shown'
    case 'submitted':
      return 'Submitted'
    case 'skipped':
      return 'Skipped'
    default: {
      const exhaustive: never = status
      return exhaustive
    }
  }
}

export function attemptLabel(problem: PracticeProblem): string | null {
  if (problem.attempt) {
    return problem.attempt.classification === 'assisted'
      ? 'Assisted attempt'
      : 'Independent attempt'
  }
  return null
}

export function getHelpEvents(problem: PracticeProblem | null): HelpEvent[] {
  if (problem && 'help' in problem && Array.isArray(problem.help)) {
    return problem.help as HelpEvent[]
  }
  return []
}

export function isAssisted(problem: PracticeProblem): boolean {
  return (
    getHelpEvents(problem).some((event) => event.kind === 'hint') ||
    problem.attempt?.classification === 'assisted'
  )
}
