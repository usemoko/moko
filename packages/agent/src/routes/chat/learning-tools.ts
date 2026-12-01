/**
 * Moko-owned learning tools for chat turns (specs #86–#88).
 *
 * Tools always terminate the agent loop after the batch so hidden arguments
 * (especially prepared solutions and unaccepted hints) never ride a second
 * provider request. Parameter objects are intentionally loose JSON Schema;
 * strict non-blank checks and mode gates live in execute so validation errors
 * never echo secrets into tool-result text.
 */

import { randomUUID } from 'node:crypto'

import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { LearningEffect } from '@moko/learning'
import type { TeachingTurnMode } from '@moko/learning/teaching'

/** Hardcoded model-facing errors — never include raw args or solutions. */
const ERR_MALFORMED = 'Invalid tool arguments.'
const ERR_WRONG_MODE = 'That tool is not available on this turn.'
const ERR_DUPLICATE_SOLUTION = 'The prepared solution must not appear in the statement.'
const ERR_UNKNOWN_ATTEMPT = 'Unknown or ineligible attempt.'
const ERR_NO_PROBLEM = 'No unfinished practice problem for this turn.'

/** Mutable outcomes collected for one provider attempt (reset on OAuth retry). */
interface LearningRunState {
  mode: TeachingTurnMode
  effects: LearningEffect[]
  /** Reply text taken from a structured tool (check, feedback, clarification). */
  replyText: string | undefined
  /** Successful practice proposal to emit after commit. */
  practice: { id: string; statement: string } | undefined
  /** True once any tool call was attempted (including rejected). */
  sawToolCall: boolean
  /** Feedback turn may only bind this attempt. */
  expectedAttemptId: string | undefined
  /** Help turn binds tools to this unfinished problem. */
  problemId: string | undefined
}

function textResult(
  text: string,
  extras: Partial<AgentToolResult> & { isError?: boolean } = {},
): AgentToolResult {
  return {
    content: [{ type: 'text', text }],
    details: {},
    terminate: true,
    ...extras,
  }
}

function readParam(params: unknown, key: string): unknown {
  if (params !== null && typeof params === 'object' && key in params) {
    const record: Record<string, unknown> = { ...params }
    return record[key]
  }
  return undefined
}

function nonBlank(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

/** True when solution is an exact or obvious substring of the statement. */
function solutionLeaksIntoStatement(statement: string, solution: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/gu, ' ').trim()
  const s = norm(statement)
  const sol = norm(solution)
  if (sol.length === 0 || s === sol) {
    return true
  }
  return sol.length >= 8 && s.includes(sol)
}

/** Loose object schema so pi validation never stringifies secret args on failure. */
const looseObject = {
  type: 'object',
  additionalProperties: true,
} as const

function askCheckQuestionTool(state: LearningRunState): AgentTool {
  return {
    name: 'ask_check_question',
    label: 'Ask check question',
    description:
      'Ask one focused check question when the answer would change where teaching starts. The question is shown to the learner.',
    parameters: {
      ...looseObject,
      properties: { question: { type: 'string' } },
    },
    execute: async (_id, params) => {
      state.sawToolCall = true
      if (state.mode !== 'normal') {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      const question = nonBlank(readParam(params, 'question'))
      if (question === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      state.effects.push({ kind: 'check', question })
      state.replyText = question
      return textResult(question)
    },
  }
}

function proposePracticeProblemTool(state: LearningRunState): AgentTool {
  return {
    name: 'propose_practice_problem',
    label: 'Propose practice problem',
    description:
      'Propose one fresh practice problem with a hidden prepared solution. Only on an explicit practice turn.',
    parameters: {
      ...looseObject,
      properties: {
        statement: { type: 'string' },
        solution: { type: 'string' },
      },
    },
    execute: async (_id, params) => {
      state.sawToolCall = true
      if (state.mode !== 'problem') {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      const statement = nonBlank(readParam(params, 'statement'))
      const solution = nonBlank(readParam(params, 'solution'))
      if (statement === undefined || solution === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      if (solutionLeaksIntoStatement(statement, solution)) {
        return textResult(ERR_DUPLICATE_SOLUTION, { isError: true })
      }
      const id = randomUUID()
      state.effects.push({ kind: 'problem', id, statement, solution })
      state.practice = { id, statement }
      return textResult('Practice problem recorded.')
    },
  }
}

function giveAttemptFeedbackTool(state: LearningRunState): AgentTool {
  return {
    name: 'give_attempt_feedback',
    label: 'Give attempt feedback',
    description:
      'Give feedback on one submitted independent attempt. Bind only to the attempt id provided for this turn.',
    parameters: {
      ...looseObject,
      properties: {
        attemptId: { type: 'string' },
        text: { type: 'string' },
      },
    },
    execute: async (_id, params) => {
      state.sawToolCall = true
      if (state.mode !== 'feedback') {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      const attemptId = nonBlank(readParam(params, 'attemptId'))
      const text = nonBlank(readParam(params, 'text'))
      if (attemptId === undefined || text === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      if (state.expectedAttemptId !== undefined && attemptId !== state.expectedAttemptId) {
        return textResult(ERR_UNKNOWN_ATTEMPT, { isError: true })
      }
      state.effects.push({ kind: 'feedback', attemptId, text })
      state.replyText = text
      return textResult(text)
    },
  }
}

function offerHintTool(state: LearningRunState): AgentTool {
  return {
    name: 'offer_hint',
    label: 'Offer hint',
    description:
      'Offer a method hint for the unfinished practice problem. The learner sees the text only after accepting in Focus — never write the hint in chat prose.',
    parameters: {
      ...looseObject,
      properties: { text: { type: 'string' } },
    },
    execute: async (_id, params) => {
      state.sawToolCall = true
      if (state.mode !== 'help') {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      const problemId = state.problemId
      if (problemId === undefined) {
        return textResult(ERR_NO_PROBLEM, { isError: true })
      }
      const text = nonBlank(readParam(params, 'text'))
      if (text === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      const id = randomUUID()
      state.effects.push({ kind: 'hint-offered', problemId, id, text })
      // Intentionally no replyText: hint body must not become durable chat text.
      return textResult('Hint offer recorded for Focus acceptance.')
    },
  }
}

function recordClarificationTool(state: LearningRunState): AgentTool {
  return {
    name: 'record_clarification',
    label: 'Record clarification',
    description:
      'Clarify what the unfinished practice problem asks or assumes, without teaching how to solve it. This text is shown to the learner.',
    parameters: {
      ...looseObject,
      properties: { text: { type: 'string' } },
    },
    execute: async (_id, params) => {
      state.sawToolCall = true
      if (state.mode !== 'help') {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      const problemId = state.problemId
      if (problemId === undefined) {
        return textResult(ERR_NO_PROBLEM, { isError: true })
      }
      const text = nonBlank(readParam(params, 'text'))
      if (text === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      state.effects.push({ kind: 'clarification', problemId, text })
      state.replyText = text
      return textResult(text)
    },
  }
}

function markSolutionSeenTool(state: LearningRunState): AgentTool {
  return {
    name: 'mark_solution_seen',
    label: 'Mark solution seen',
    description:
      'Record that the solution to the unfinished practice problem was given away before submission.',
    parameters: {
      ...looseObject,
      properties: {},
    },
    execute: async () => {
      state.sawToolCall = true
      if (state.mode !== 'help') {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      const problemId = state.problemId
      if (problemId === undefined) {
        return textResult(ERR_NO_PROBLEM, { isError: true })
      }
      state.effects.push({ kind: 'solution-seen', problemId })
      return textResult('Solution-seen recorded.')
    },
  }
}

/** Exactly the learning tools allowed for this turn mode. */
function toolsForMode(state: LearningRunState): AgentTool[] {
  switch (state.mode) {
    case 'normal':
      return [askCheckQuestionTool(state)]
    case 'problem':
      return [proposePracticeProblemTool(state)]
    case 'feedback':
      return [giveAttemptFeedbackTool(state)]
    case 'help':
      return [offerHintTool(state), recordClarificationTool(state), markSolutionSeenTool(state)]
  }
}

function createLearningRunState(
  mode: TeachingTurnMode,
  expectedAttemptId?: string,
  problemId?: string,
): LearningRunState {
  return {
    mode,
    effects: [],
    replyText: undefined,
    practice: undefined,
    sawToolCall: false,
    expectedAttemptId,
    problemId,
  }
}

export { createLearningRunState, toolsForMode, ERR_MALFORMED, ERR_WRONG_MODE }
export type { LearningRunState }
