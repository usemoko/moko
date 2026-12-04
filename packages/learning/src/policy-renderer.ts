import type { TeachingTurnMode } from '@moko/agent-contract'
import { TEACHING_DIAL_LEVELS } from '@moko/agent-contract/teaching-dials'
import type { TeachingDialLevel } from '@moko/agent-contract/teaching-dials'

const POLICY_RENDERER_VERSION = 'policy-renderer-v1'
const POLICY_TAG_LINE_CAP = 3
const POLICY_TAG_MAX_LENGTH = 40

const TEACHING_DIALS = {
  guidance: {
    modes: ['problem'],
    levels: TEACHING_DIAL_LEVELS.guidance,
    defaultLevel: 'independent_problem',
    learnerOnly: [],
  },
  sequence: {
    modes: ['normal'],
    levels: TEACHING_DIAL_LEVELS.sequence,
    defaultLevel: 'explain_first',
    learnerOnly: [],
  },
  hint_start: {
    modes: ['help'],
    levels: TEACHING_DIAL_LEVELS.hint_start,
    defaultLevel: 'method',
    learnerOnly: [],
  },
  questioning: {
    modes: ['normal'],
    levels: TEACHING_DIAL_LEVELS.questioning,
    defaultLevel: 'low',
    learnerOnly: ['none'],
  },
  depth: {
    modes: ['normal', 'feedback'],
    levels: TEACHING_DIAL_LEVELS.depth,
    defaultLevel: 'brief',
    learnerOnly: [],
  },
} as const satisfies Record<
  string,
  {
    modes: readonly TeachingTurnMode[]
    levels: readonly TeachingDialLevel[]
    defaultLevel: TeachingDialLevel
    learnerOnly: readonly TeachingDialLevel[]
  }
>

type TeachingDial = keyof typeof TEACHING_DIALS
type DialLevel<D extends TeachingDial> = (typeof TEACHING_DIALS)[D]['levels'][number]
type DialLevels = { [D in TeachingDial]: DialLevel<D> }
type AnyDialLevel = DialLevel<TeachingDial>

const DIAL_ORDER: readonly TeachingDial[] = [
  'guidance',
  'sequence',
  'hint_start',
  'questioning',
  'depth',
]

const DIAL_SENTENCES: { readonly [D in TeachingDial]: Readonly<Record<DialLevel<D>, string>> } = {
  guidance: {
    worked_example:
      'Make the problem a worked example: show a fully worked similar case first, then ask the learner to solve a close variant.',
    completion:
      'Make the problem a completion problem: give a partly worked solution and ask the learner to finish the remaining steps.',
    guided_problem:
      'Make the problem a guided problem: break it into small steps with a prompt for each, without working any step.',
    independent_problem:
      'Make the problem an independent problem: state the task without worked steps or scaffolding.',
  },
  sequence: {
    explain_first: "Prefer a short, clear explanation when the learner's intent is already clear.",
    predict_then_explain:
      'Before explaining, ask the learner to predict the answer or outcome in a sentence, then explain building on their prediction.',
    attempt_first:
      'Before explaining, invite the learner to attempt the idea themselves, then explain building on their attempt.',
  },
  hint_start: {
    worked_step:
      'When offering a hint, start with a worked step: show the next step of the method worked out.',
    method:
      'When offering a hint, start with the method: name the approach or principle to apply without working any step.',
    nudge:
      'When offering a hint, start with a nudge: point to what to look at or reconsider without naming the method.',
  },
  questioning: {
    high: 'Ask a focused check question before explaining and another after each key point.',
    medium: 'Ask one focused check question before explaining and one after the explanation.',
    low: 'Ask at most one focused check question first, and only when the answer would change where teaching starts.',
    none: 'Do not ask check questions; the learner chose to go without them.',
  },
  depth: {
    stepwise: 'Explain step by step, spelling out each step and why it follows.',
    standard: 'Explain at a standard depth: cover the key steps and the reasoning that links them.',
    brief:
      'Keep explanations and feedback brief. Offer a short guided sequence only when the learner asks for scaffolding.',
  },
}

const DEFAULT_DIAL_LEVELS: DialLevels = {
  guidance: TEACHING_DIALS.guidance.defaultLevel,
  sequence: TEACHING_DIALS.sequence.defaultLevel,
  hint_start: TEACHING_DIALS.hint_start.defaultLevel,
  questioning: TEACHING_DIALS.questioning.defaultLevel,
  depth: TEACHING_DIALS.depth.defaultLevel,
}

function dialSentence<D extends TeachingDial>(dial: D, level: DialLevel<D>): string {
  return DIAL_SENTENCES[dial][level]
}

function renderPolicy(mode: TeachingTurnMode, levels: DialLevels): string[] {
  return DIAL_ORDER.filter((dial) =>
    (TEACHING_DIALS[dial].modes as readonly TeachingTurnMode[]).includes(mode),
  ).map((dial) => dialSentence(dial, levels[dial]))
}

function renderTagPolicy(
  mode: TeachingTurnMode,
  tagLevels: Readonly<Record<string, Partial<DialLevels>>>,
): string[] {
  const lines: string[] = []
  for (const [tag, levels] of Object.entries(tagLevels)) {
    for (const dial of DIAL_ORDER) {
      const level = levels[dial]
      if (
        level === undefined ||
        !(TEACHING_DIALS[dial].modes as readonly TeachingTurnMode[]).includes(mode)
      ) {
        continue
      }
      const name = tag.slice(0, POLICY_TAG_MAX_LENGTH)
      lines.push(`For the concept "${name}": ${dialSentence(dial, level)}`)
    }
  }
  return lines.slice(0, POLICY_TAG_LINE_CAP)
}

export {
  POLICY_TAG_LINE_CAP,
  POLICY_TAG_MAX_LENGTH,
  renderTagPolicy,
  DEFAULT_DIAL_LEVELS,
  DIAL_ORDER,
  DIAL_SENTENCES,
  POLICY_RENDERER_VERSION,
  TEACHING_DIALS,
  renderPolicy,
}
function isDialLevel(dial: TeachingDial, level: string): level is AnyDialLevel {
  return (TEACHING_DIALS[dial].levels as readonly string[]).includes(level)
}

export { isDialLevel }
export type { AnyDialLevel, DialLevel, DialLevels, TeachingDial }
