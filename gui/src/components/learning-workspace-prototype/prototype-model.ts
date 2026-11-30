import type { Dispatch, SetStateAction } from 'react'

type VariantKey = 'conversation' | 'companion' | 'focus'
type ScenarioKey = 'explanation' | 'assisted' | 'unfinished'

interface PracticeState {
  started: boolean
  active: boolean
  draft: string
  hintVisible: boolean
  solutionVisible: boolean
  submitted: boolean
  assisted: boolean
}

interface PrototypeMessage {
  id: string
  text: string
}

interface LearningVariantProps {
  scenario: ScenarioKey
  practice: PracticeState
  continued: boolean
  messages: PrototypeMessage[]
  model: string
  modelSwitched: boolean
  onStartFresh: () => void
  onResume: () => void
  onLeave: () => void
  onGetHelp: () => void
  onReveal: () => void
  onSubmit: () => void
  onDraftChange: (draft: string) => void
  onContinue: () => void
  onSend: (message: string) => void
  onModelChange: (model: string) => void
}

type StatusSetter = Dispatch<SetStateAction<string>>

const PROBLEM =
  'A client writes v2 to the leader and receives success. It then reads twice, and each read can go to a different replica. Can the client see v2 and then v1? Explain why, and state any assumption you make about intervening writes.'
const INITIAL_DRAFT =
  "Yes. The first read can reach a replica that has applied v2, and the second can reach one still at v1. I'm assuming no later writes."
const HINT =
  'Track which replica serves each read and which write that replica has applied. A successful leader acknowledgment does not mean every replica has applied v2.'
const SOLUTION =
  'Yes, assuming no intervening writes. If the first read goes to an up-to-date replica it returns v2; a later read to a lagging replica can return v1. Read-your-writes consistency would prevent this regression.'
const FEEDBACK =
  'You connected the regression to different replicas and their applied versions. Your no-intervening-writes assumption is the important boundary.'
const ORIGINAL_MODEL = 'Claude Sonnet 4.5'

function initialPractice(scenario: ScenarioKey): PracticeState {
  if (scenario === 'unfinished') {
    return {
      started: true,
      active: false,
      draft: INITIAL_DRAFT,
      hintVisible: true,
      solutionVisible: false,
      submitted: false,
      assisted: true,
    }
  }
  return {
    started: false,
    active: false,
    draft: '',
    hintVisible: false,
    solutionVisible: false,
    submitted: false,
    assisted: false,
  }
}

function pausedRecap(scenario: ScenarioKey, practice: PracticeState) {
  if (practice.submitted) {
    return {
      eyebrow: 'Yesterday · Submitted attempt',
      title: practice.assisted
        ? 'You reasoned through this problem with help'
        : 'You explained this case independently',
      body: practice.assisted
        ? 'You used the replica-lag hint, then connected each read to the version its replica had applied.'
        : 'You connected the v2 → v1 regression to different replicas without a solution hint.',
      actionLabel: 'Try a fresh problem',
      action: 'start' as const,
    }
  }
  if (practice.solutionVisible) {
    return {
      eyebrow: 'Yesterday · Solution revealed',
      title: 'You reviewed the solution before submitting',
      body: 'The explanation and your draft stay readable. A fresh problem is the next useful independent attempt.',
      actionLabel: 'Try a fresh problem',
      action: 'start' as const,
    }
  }
  return {
    eyebrow: scenario === 'unfinished' ? 'Yesterday · Unfinished problem' : 'Practice paused',
    title: 'You stopped midway through a stale-reads problem',
    body: `${practice.hintVisible ? 'One hint is open' : 'No hint is open'}; the solution is still hidden. Your ${practice.draft ? 'draft' : 'empty response'} is saved in this prototype.`,
    actionLabel: 'Resume problem',
    action: 'resume' as const,
  }
}

function getRecap(scenario: ScenarioKey, practice: PracticeState) {
  if (practice.started && !practice.active) {
    return pausedRecap(scenario, practice)
  }
  if (scenario === 'assisted') {
    return {
      eyebrow: 'Yesterday · Assisted attempt',
      title: 'You explained a stale-read regression with help',
      body: 'You used a hint about replica lag, then reasoned through how one client can read v2 and later v1.',
      actionLabel: 'Try a fresh problem',
      action: 'start' as const,
    }
  }
  return {
    eyebrow: 'Yesterday · Explanation',
    title: 'You learned why acknowledgment can precede replication',
    body: 'The last explanation covered why a leader can acknowledge v2 before every replica has applied it.',
    actionLabel: 'Try a fresh problem',
    action: 'start' as const,
  }
}

function attemptLabel(practice: PracticeState) {
  if (practice.submitted) {
    return practice.assisted ? 'Assisted attempt' : 'Independent attempt'
  }
  return practice.hintVisible ? 'Assisted · Hint shown' : 'Independent so far'
}

function stateSummary(practice: PracticeState) {
  if (!practice.started) {
    return 'No active problem · Practice not started'
  }
  const visibility = practice.solutionVisible ? 'Solution shown' : 'Solution hidden'
  const submission = practice.submitted ? 'Submitted' : 'Not submitted'
  return `${practice.active ? 'Problem open' : 'Problem paused'} · ${practice.hintVisible ? 'Hint shown' : 'No hint'} · ${visibility} · ${submission}`
}

export {
  attemptLabel,
  FEEDBACK,
  getRecap,
  HINT,
  INITIAL_DRAFT,
  initialPractice,
  ORIGINAL_MODEL,
  PROBLEM,
  SOLUTION,
  stateSummary,
  type LearningVariantProps,
  type PracticeState,
  type PrototypeMessage,
  type ScenarioKey,
  type StatusSetter,
  type VariantKey,
}
