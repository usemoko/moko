import type { TeachingDialId, TeachingDialLevel, TeachingNote } from '@moko/agent-contract'
import type { ProfileDialLink, ProfileStatedCategory } from '@moko/agent-contract/learner-profile'
import { TEACHING_DIAL_IDS, TEACHING_DIAL_LEVELS } from '@moko/agent-contract/teaching-dials'
import type { TeachingDialLevelOf } from '@moko/agent-contract/teaching-dials'

interface LevelText {
  label: string
  setting: string
  phrase: string
}

const DIAL_LABELS: Record<TeachingDialId, string> = {
  guidance: 'Problem guidance',
  sequence: 'Explanation order',
  hint_start: 'First hint',
  questioning: 'Check questions',
  depth: 'Explanation depth',
}

const LEVEL_TEXT: { [D in TeachingDialId]: Record<TeachingDialLevelOf<D>, LevelText> } = {
  guidance: {
    worked_example: {
      label: 'Worked example',
      setting: 'Worked example first',
      phrase: 'worked examples',
    },
    completion: {
      label: 'Completion',
      setting: 'Partly worked problems',
      phrase: 'completion problems',
    },
    guided_problem: {
      label: 'Guided problem',
      setting: 'Guided step-by-step problems',
      phrase: 'guided problems',
    },
    independent_problem: {
      label: 'Independent problem',
      setting: 'Problems without scaffolding',
      phrase: 'independent problems',
    },
  },
  sequence: {
    explain_first: { label: 'Explain first', setting: 'Explain first', phrase: 'explaining first' },
    predict_then_explain: {
      label: 'Predict then explain',
      setting: 'Let me predict before explaining',
      phrase: 'a prediction before explaining',
    },
    attempt_first: {
      label: 'Attempt first',
      setting: 'Let me try before explaining',
      phrase: 'an attempt before explaining',
    },
  },
  hint_start: {
    worked_step: {
      label: 'Worked step',
      setting: 'Hints start with a worked step',
      phrase: 'a worked step',
    },
    method: { label: 'Method', setting: 'Hints start with the method', phrase: 'the method' },
    nudge: { label: 'Nudge', setting: 'Hints start with a nudge', phrase: 'a nudge' },
  },
  questioning: {
    high: { label: 'High', setting: 'Check my understanding often', phrase: 'frequent checks' },
    medium: {
      label: 'Medium',
      setting: 'Check before and after explaining',
      phrase: 'checks before and after explaining',
    },
    low: { label: 'Low', setting: 'At most one check question', phrase: 'at most one check' },
    none: { label: 'None', setting: 'No check questions', phrase: 'no check questions' },
  },
  depth: {
    stepwise: {
      label: 'Stepwise',
      setting: 'Step-by-step explanations',
      phrase: 'step-by-step explanations',
    },
    standard: {
      label: 'Standard',
      setting: 'Standard-depth explanations',
      phrase: 'standard-depth explanations',
    },
    brief: { label: 'Brief', setting: 'Brief explanations', phrase: 'brief explanations' },
  },
}

function levelText(level: TeachingDialLevel): LevelText {
  for (const dial of TEACHING_DIAL_IDS) {
    const text = (LEVEL_TEXT[dial] as Partial<Record<TeachingDialLevel, LevelText>>)[level]
    if (text !== undefined) return text
  }
  return { label: level, setting: level, phrase: level }
}

function levelLabel(level: TeachingDialLevel): string {
  return levelText(level).label
}

function levelPhrase(level: TeachingDialLevel): string {
  return levelText(level).phrase
}

interface DialLinkOption {
  value: string
  label: string
  link: ProfileDialLink
}

const DIAL_LINK_OPTIONS: DialLinkOption[] = TEACHING_DIAL_IDS.flatMap((dial) =>
  TEACHING_DIAL_LEVELS[dial].map((level) => ({
    value: `${dial}:${level}`,
    label: `${DIAL_LABELS[dial]}: ${levelText(level).setting}`,
    link: { dial, level } as ProfileDialLink,
  })),
)

function dialLinkValue(link: ProfileDialLink | undefined): string {
  return link === undefined ? '' : `${link.dial}:${link.level}`
}

function dialLinkFor(value: string): ProfileDialLink | undefined {
  return DIAL_LINK_OPTIONS.find((option) => option.value === value)?.link
}

function dialLinkLabel(link: ProfileDialLink): string {
  return `${DIAL_LABELS[link.dial]}: ${levelText(link.level).setting}`
}

const STATED_CATEGORY_LABELS: Record<ProfileStatedCategory, string> = {
  background: 'Background',
  preference: 'How I like explanations',
  interest: 'Interest',
}

const PROFILE_NOTE_LEADS = {
  'profile-entry': 'Added to your profile',
  'profile-evidence': 'Seen again for your profile',
  'profile-merge': 'Merged profile entries into',
} as const

function noteText(note: TeachingNote): string {
  if (note.kind === 'pending') return note.text
  if (note.kind !== 'override') return `${PROFILE_NOTE_LEADS[note.kind]}: ${note.text}`
  const where = note.tag === undefined ? '' : ` for ${note.tag}`
  const scope = note.scope === 'project' ? 'this Project' : 'this chat'
  return `${DIAL_LABELS[note.dial]}: ${levelLabel(note.level)}${where} in ${scope}`
}

export {
  DIAL_LABELS,
  DIAL_LINK_OPTIONS,
  dialLinkFor,
  dialLinkLabel,
  dialLinkValue,
  levelLabel,
  levelPhrase,
  noteText,
  STATED_CATEGORY_LABELS,
}
export type { DialLinkOption }
