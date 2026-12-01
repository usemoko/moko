/**
 * Local activity summary + next-step kind priority for Standalone Focus (#90).
 */
import type { FocusActivity, FocusNextStepKind } from '@moko/agent-contract/focus'

import { JSON_NULL } from './focus-json.js'
import { SELF_REPORT } from './focus-model.js'

const EXPLICIT_REQUEST =
  /\b(?:what|which)\s+should\s+i\b|\bnext\s+step\b|\bwhere\s+(?:do|should)\s+i\b|\bwhat\s+(?:do|to)\s+(?:i\s+)?(?:work\s+on|do\s+next)\b|\bgive\s+me\s+a\s+(?:problem|challenge|exercise)\b|\blet'?s\s+practice\b|\bi\s+want\s+(?:a\s+)?(?:problem|practice|exercise)\b/iu

const STICKING_POINT =
  /\bi(?:'m|\s+am)\s+stuck\b|\bstill\s+(?:confused|unclear|lost)\b|\bdon'?t\s+(?:get|understand)\b|\bthis\s+isn'?t\s+working\b|\bhelp\s+me\s+(?:with|understand)\b/iu

interface ChatScopeRow {
  id: string
  project_id: string | null
  practice_skipped: number
  created_at: number
}

interface PracticeEvidenceRow {
  id: string
  statement: string
  draft: string
  status: 'active' | 'left' | 'skipped' | 'revealed' | 'submitted'
  created_at: number
  attempt_id: string | null
  attempt_response: string | null
  attempt_classification: 'independent' | 'assisted' | null
  feedback_text: string | null
  chat_id?: string
}

interface MessageEvidenceRow {
  role: 'user' | 'assistant'
  text: string
  created_at: number
}

/**
 * @param {MessageEvidenceRow[]} messages - chat messages
 * @param {RegExp} pattern - user-text pattern
 * @returns {MessageEvidenceRow | undefined} latest matching user message
 */
function latestMatchingUser(
  messages: MessageEvidenceRow[],
  pattern: RegExp,
): MessageEvidenceRow | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]
    if (message?.role === 'user' && pattern.test(message.text)) {
      return message
    }
  }
}

/**
 * @param {MessageEvidenceRow[]} messages - chat messages
 * @returns {boolean} self-report present
 */
function hasSelfReport(messages: MessageEvidenceRow[]): boolean {
  return messages.some((message) => message.role === 'user' && SELF_REPORT.test(message.text))
}

/**
 * @param {MessageEvidenceRow[]} messages - ordered messages
 * @param {MessageEvidenceRow} anchor - matched user message
 * @returns {boolean} true when a later array element is a user message
 */
function hasLaterUserMessage(messages: MessageEvidenceRow[], anchor: MessageEvidenceRow): boolean {
  const index = messages.indexOf(anchor)
  return index !== -1 && messages.slice(index + 1).some((message) => message.role === 'user')
}

/**
 * Unfulfilled explicit next-step / practice request only.
 * Later user turns supersede the request; a problem at/after it fulfills practice asks.
 *
 * @param {MessageEvidenceRow[]} messages - chat messages
 * @param {PracticeEvidenceRow[]} [problems] - problems in the chat
 * @returns {boolean} current unfulfilled explicit request
 */
function hasExplicitRequest(
  messages: MessageEvidenceRow[],
  problems?: PracticeEvidenceRow[],
): boolean {
  const request = latestMatchingUser(messages, EXPLICIT_REQUEST)
  if (request === undefined || hasLaterUserMessage(messages, request)) {
    return false
  }
  if (problems !== undefined) {
    return !problems.some((problem) => problem.created_at >= request.created_at)
  }
  return true
}

/**
 * Current sticking point only: latest help request not superseded or fulfilled
 * by a later problem, or assisted classification on the latest attempt.
 *
 * @param {MessageEvidenceRow[]} messages - messages
 * @param {PracticeEvidenceRow[]} problems - problems
 * @returns {boolean} current sticking point
 */
function hasStickingPoint(
  messages: MessageEvidenceRow[],
  problems: PracticeEvidenceRow[],
): boolean {
  if (problems.at(-1)?.attempt_classification === 'assisted') {
    return true
  }
  const stuck = latestMatchingUser(messages, STICKING_POINT)
  if (stuck === undefined || hasLaterUserMessage(messages, stuck)) {
    return false
  }
  return !problems.some((problem) => problem.created_at > stuck.created_at)
}

/**
 * @param {PracticeEvidenceRow | undefined} problem - latest
 * @returns {boolean} open hidden solution
 */
function unfinishedHidden(problem: PracticeEvidenceRow | undefined): boolean {
  return problem !== undefined && (problem.status === 'active' || problem.status === 'left')
}

/**
 * @param {PracticeEvidenceRow[]} problems - problems
 * @returns {boolean} independent success
 */
function independentSuccess(problems: PracticeEvidenceRow[]): boolean {
  for (let i = problems.length - 1; i >= 0; i -= 1) {
    const problem = problems[i]
    if (problem?.status === 'submitted' && problem.attempt_classification === 'independent') {
      return true
    }
  }
  return false
}

/**
 * Priority after grounded: explicit → sticking → resume → fresh → continue.
 *
 * @param {object} input - chat + evidence
 * @returns {FocusNextStepKind} required kind when grounded
 */
function groundedNextStepKind(input: {
  chat: ChatScopeRow
  messages: MessageEvidenceRow[]
  problems: PracticeEvidenceRow[]
}): FocusNextStepKind {
  const { chat, messages, problems } = input
  if (hasExplicitRequest(messages, problems)) {
    return 'explicit-request'
  }
  if (hasStickingPoint(messages, problems)) {
    return 'sticking-point'
  }
  if (unfinishedHidden(problems.at(-1))) {
    return 'resume'
  }
  if (hasSelfReport(messages) || (independentSuccess(problems) && chat.practice_skipped === 0)) {
    return 'fresh-problem'
  }
  return 'continue'
}

/**
 * Required next-step kind for the model. JSON null when the scope is empty.
 *
 * @param {ChatScopeRow} chat - chat scope row
 * @param {MessageEvidenceRow[]} messages - messages
 * @param {PracticeEvidenceRow[]} problems - problems
 * @returns {FocusNextStepKind | null} required kind or JSON null
 */
function requiredNextStepKind(
  chat: ChatScopeRow,
  messages: MessageEvidenceRow[],
  problems: PracticeEvidenceRow[],
): FocusNextStepKind | null {
  if (messages.length === 0 && problems.length === 0) {
    return JSON_NULL
  }
  return groundedNextStepKind({ chat, messages, problems })
}

/**
 * @param {string} text - source
 * @param {number} [max] - max length
 * @returns {string} truncated
 */
function truncate(text: string, max = 160): string {
  const single = text.replaceAll(/\s+/gu, ' ').trim()
  return single.length <= max ? single : `${single.slice(0, max - 1)}…`
}

/**
 * @param {PracticeEvidenceRow} latest - latest problem
 * @returns {FocusActivity | undefined} activity
 */
function activityFromProblem(latest: PracticeEvidenceRow): FocusActivity | undefined {
  const createdAt = latest.created_at
  switch (latest.status) {
    case 'active':
    case 'left': {
      const draft = latest.draft.trim().length > 0
      return {
        kind: 'unfinished-problem',
        text: draft
          ? `Unfinished problem with draft: ${truncate(latest.statement)}`
          : `Unfinished problem: ${truncate(latest.statement)}`,
        createdAt,
      }
    }
    case 'skipped': {
      return { kind: 'skip', text: `Skipped practice: ${truncate(latest.statement)}`, createdAt }
    }
    case 'revealed': {
      return {
        kind: 'reveal',
        text: `Revealed solution before submitting: ${truncate(latest.statement)}`,
        createdAt,
      }
    }
    case 'submitted': {
      return {
        kind: 'attempt',
        text: `Submitted ${latest.attempt_classification ?? 'an'} attempt: ${truncate(latest.statement)}`,
        createdAt,
      }
    }
    default: {
      return undefined
    }
  }
}

/**
 * @param {ChatScopeRow} chat - chat row
 * @param {MessageEvidenceRow[]} messages - messages
 * @param {PracticeEvidenceRow[]} problems - problems
 * @returns {FocusActivity} local activity summary
 */
function deriveActivity(
  chat: ChatScopeRow,
  messages: MessageEvidenceRow[],
  problems: PracticeEvidenceRow[],
): FocusActivity {
  const latest = problems.at(-1)
  if (latest !== undefined) {
    const fromProblem = activityFromProblem(latest)
    if (fromProblem !== undefined) {
      return fromProblem
    }
  }
  const lastMessage = messages.at(-1)
  if (lastMessage !== undefined) {
    const prefix =
      lastMessage.role === 'assistant'
        ? 'Left off after an explanation: '
        : 'Left off after your message: '
    return {
      kind: 'explanation',
      text: `${prefix}${truncate(lastMessage.text)}`,
      createdAt: lastMessage.created_at,
    }
  }
  return { kind: 'empty', text: 'No activity in this chat yet.', createdAt: chat.created_at }
}

export { deriveActivity, hasExplicitRequest, hasSelfReport, requiredNextStepKind }
export type { ChatScopeRow, MessageEvidenceRow, PracticeEvidenceRow }
