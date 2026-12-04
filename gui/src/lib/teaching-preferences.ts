import type { ProfileDialLink } from '@moko/agent-contract/learner-profile'

interface TeachingPreference {
  value: string
  label: string
  link: ProfileDialLink
}

const PREFERENCES: [ProfileDialLink['dial'], string, string][] = [
  ['guidance', 'worked_example', 'Worked example first'],
  ['guidance', 'completion', 'Partly worked problems'],
  ['guidance', 'guided_problem', 'Guided step-by-step problems'],
  ['guidance', 'independent_problem', 'Problems without scaffolding'],
  ['sequence', 'explain_first', 'Explain first'],
  ['sequence', 'predict_then_explain', 'Let me predict before explaining'],
  ['sequence', 'attempt_first', 'Let me try before explaining'],
  ['hint_start', 'worked_step', 'Hints start with a worked step'],
  ['hint_start', 'method', 'Hints start with the method'],
  ['hint_start', 'nudge', 'Hints start with a nudge'],
  ['questioning', 'high', 'Check my understanding often'],
  ['questioning', 'medium', 'Check before and after explaining'],
  ['questioning', 'low', 'At most one check question'],
  ['questioning', 'none', 'No check questions'],
  ['depth', 'stepwise', 'Step-by-step explanations'],
  ['depth', 'standard', 'Standard-depth explanations'],
  ['depth', 'brief', 'Brief explanations'],
]

const TEACHING_PREFERENCES: TeachingPreference[] = PREFERENCES.map(([dial, level, label]) => ({
  value: `${dial}:${level}`,
  label,
  link: { dial, level },
}))

function preferenceValue(link: ProfileDialLink | undefined): string {
  return link === undefined ? '' : `${link.dial}:${link.level}`
}

function preferenceFor(value: string): ProfileDialLink | undefined {
  return TEACHING_PREFERENCES.find((preference) => preference.value === value)?.link
}

function preferenceLabel(link: ProfileDialLink): string {
  return (
    TEACHING_PREFERENCES.find((preference) => preference.value === preferenceValue(link))?.label ??
    `${link.dial}: ${link.level}`
  )
}

export { preferenceFor, preferenceLabel, preferenceValue, TEACHING_PREFERENCES }
export type { TeachingPreference }
