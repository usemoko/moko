import type {
  FocusActivity,
  FocusActivityExchange,
  FocusNextStepKind,
} from '@moko/agent-contract/focus'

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
  chat_id?: string
}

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

function hasSelfReport(messages: MessageEvidenceRow[]): boolean {
  return messages.some((message) => message.role === 'user' && SELF_REPORT.test(message.text))
}

function hasLaterUserMessage(messages: MessageEvidenceRow[], anchor: MessageEvidenceRow): boolean {
  const index = messages.indexOf(anchor)
  return index !== -1 && messages.slice(index + 1).some((message) => message.role === 'user')
}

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

function unfinishedHidden(problem: PracticeEvidenceRow | undefined): boolean {
  return problem !== undefined && (problem.status === 'active' || problem.status === 'left')
}

function independentSuccess(problems: PracticeEvidenceRow[]): boolean {
  for (let i = problems.length - 1; i >= 0; i -= 1) {
    const problem = problems[i]
    if (problem?.status === 'submitted' && problem.attempt_classification === 'independent') {
      return true
    }
  }
  return false
}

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

function truncate(text: string, max = 160): string {
  const single = text.replaceAll(/\s+/gu, ' ').trim()
  return single.length <= max ? single : `${single.slice(0, max - 1)}…`
}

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

function lastExchange(messages: MessageEvidenceRow[]): FocusActivityExchange {
  const last = messages.at(-1)
  if (last?.role === 'user') {
    return { user: truncate(last.text) }
  }
  const previous = messages.at(-2)
  const reply = last === undefined ? {} : { reply: truncate(last.text) }
  return previous?.role === 'user' ? { user: truncate(previous.text), ...reply } : reply
}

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
      exchange: lastExchange(messages),
      ...(lastMessage.chat_id === undefined ? {} : { chatId: lastMessage.chat_id }),
    }
  }
  return { kind: 'empty', text: 'No activity in this chat yet.', createdAt: chat.created_at }
}

export { deriveActivity, hasExplicitRequest, hasSelfReport, requiredNextStepKind }
export type { ChatScopeRow, MessageEvidenceRow, PracticeEvidenceRow }
