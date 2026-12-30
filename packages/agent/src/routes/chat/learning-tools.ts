import { randomUUID } from 'node:crypto'

import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { AttemptOutcome } from '@moko/agent-contract'
import type { LearningEffect } from '@moko/learning'
import { DIAL_ORDER, TEACHING_DIALS } from '@moko/learning/policy-renderer'
import type { FormatPlan } from '@moko/learning/practice-format'
import {
  isAttemptOutcome,
  normalizeConceptTags,
  normalizeMisconception,
} from '@moko/learning/scope-state'
import type { TeachingTurnMode } from '@moko/learning/teaching'

import type { PracticeRunner } from '../../runner/practice-tests.js'
import { checkProposedFormat, FORMAT_PROPERTY } from './practice-format-tool.js'
import { prepareProposedTests, readProposedTests, TEST_PROPERTIES } from './practice-tests-tool.js'
import { askPredictionCheckTool } from './prediction-check-tool.js'
import {
  isProfileNoteKind,
  parseProfileNote,
  PROFILE_NOTE_GUIDANCE,
  PROFILE_NOTE_KINDS,
  PROFILE_NOTE_PROPERTIES,
} from './profile-note.js'

const ERR_MALFORMED = 'Invalid tool arguments.'
const ERR_WRONG_MODE = 'That tool is not available on this turn.'
const ERR_DUPLICATE_SOLUTION = 'The prepared solution must not appear in the statement.'
const ERR_UNKNOWN_ATTEMPT = 'Unknown or ineligible attempt.'
const ERR_NO_PROBLEM = 'No unfinished practice problem for this turn.'
const ERR_ONE_NOTE = 'Only one teaching note per turn.'
const TEACHING_NOTE_TOOL = 'record_teaching_note'

interface LearningRunState {
  mode: TeachingTurnMode
  effects: LearningEffect[]
  replyText: string | undefined
  practice: { id: string; statement: string } | undefined
  sawToolCall: boolean
  expectedAttemptId: string | undefined
  problemId: string | undefined
  offeredPassageIds: ReadonlySet<string>
  allowFocusRevise: boolean
  pendingCheck: boolean
  allowTeachingNote: boolean
  runner: PracticeRunner | undefined
  formatPlan?: FormatPlan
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

function solutionLeaksIntoStatement(statement: string, solution: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/gu, ' ').trim()
  const s = norm(statement)
  const sol = norm(solution)
  if (sol.length === 0 || s === sol) {
    return true
  }
  return sol.length >= 8 && s.includes(sol)
}

function readPassageIds(value: unknown): string[] | undefined {
  if (value === undefined || value === null) {
    return []
  }
  if (!Array.isArray(value)) {
    return undefined
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (typeof entry !== 'string') {
      return undefined
    }
    const id = entry.trim()
    if (id.length === 0) {
      return undefined
    }
    if (seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

function readTags(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) return undefined
  return normalizeConceptTags(value)
}

function readAssessment(
  params: unknown,
): { outcome?: AttemptOutcome; misconception?: string } | undefined {
  const outcome = readParam(params, 'outcome') ?? undefined
  if (outcome !== undefined && !isAttemptOutcome(outcome)) return undefined
  const misconception = normalizeMisconception(readParam(params, 'misconception'))
  return {
    ...(outcome !== undefined ? { outcome } : {}),
    ...(misconception !== undefined ? { misconception } : {}),
  }
}

const OUTCOME_PROPERTIES = {
  outcome: { type: 'string', enum: ['solved', 'partial', 'not_yet'] },
  misconception: { type: 'string' },
} as const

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
      properties: { question: { type: 'string' }, tag: { type: 'string' } },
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
      const tag = nonBlank(readParam(params, 'tag'))
      state.effects.push({ kind: 'check', question, ...(tag !== undefined ? { tag } : {}) })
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
      'Propose one fresh practice problem with a hidden prepared solution and 1–2 concept tags. Only on an explicit practice turn. Reuse a tag from the scope list when it fits. When Project source excerpts are present and the solution relies on them, pass their passage ids as solutionPassageIds.',
    parameters: {
      ...looseObject,
      properties: {
        statement: { type: 'string' },
        solution: { type: 'string' },
        solutionPassageIds: { type: 'array', items: { type: 'string' } },
        tags: { type: 'array', items: { type: 'string' } },
        ...TEST_PROPERTIES,
        ...FORMAT_PROPERTY,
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
      const passageIds = readPassageIds(readParam(params, 'solutionPassageIds'))
      if (passageIds === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      for (const passageId of passageIds) {
        if (!state.offeredPassageIds.has(passageId)) {
          return textResult(ERR_MALFORMED, { isError: true })
        }
      }
      const tags = readTags(readParam(params, 'tags'))
      if (tags === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      const format = checkProposedFormat(
        state.formatPlan,
        tags,
        readParam(params, 'format'),
        solution,
      )
      if (!format.ok) {
        return textResult(format.error, { isError: true })
      }
      const proposed = readProposedTests(readParam(params, 'language'), readParam(params, 'tests'))
      if (proposed === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      if (proposed !== null && format.format?.kind === 'choice') {
        return textResult('A multiple-choice problem takes no tests.', { isError: true })
      }
      const tests =
        proposed === null ? undefined : await prepareProposedTests(state.runner, proposed, solution)
      const id = randomUUID()
      state.effects.push({
        kind: 'problem',
        id,
        statement,
        solution,
        ...(passageIds.length > 0 ? { solutionPassageIds: passageIds } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(tests !== undefined ? { tests } : {}),
        ...(format.format !== undefined ? { format: format.format } : {}),
      })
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
      'Give feedback on one submitted attempt. Bind only to the attempt id provided for this turn. Record its outcome (solved, partial or not_yet) and, only when the attempt showed one, a one-line misconception note.',
    parameters: {
      ...looseObject,
      properties: {
        attemptId: { type: 'string' },
        text: { type: 'string' },
        ...OUTCOME_PROPERTIES,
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
      const assessment = readAssessment(params)
      if (assessment === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      state.effects.push({ kind: 'feedback', attemptId, text, ...assessment })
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

function correctFeedbackTool(state: LearningRunState): AgentTool {
  return {
    name: 'correct_feedback',
    label: 'Correct feedback',
    description:
      'Append a correction when earlier attempt feedback was wrong. Never rewrites the original feedback; bind to the attempt id under discussion. Pass outcome or misconception only to amend the recorded ones.',
    parameters: {
      ...looseObject,
      properties: {
        attemptId: { type: 'string' },
        text: { type: 'string' },
        ...OUTCOME_PROPERTIES,
      },
    },
    execute: async (_id, params) => {
      state.sawToolCall = true
      if (state.mode !== 'normal') {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      const attemptId = nonBlank(readParam(params, 'attemptId'))
      const text = nonBlank(readParam(params, 'text'))
      if (attemptId === undefined || text === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      const assessment = readAssessment(params)
      if (assessment === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      const id = randomUUID()
      state.effects.push({ kind: 'correction', attemptId, id, text, ...assessment })
      state.replyText = text
      return textResult(text)
    },
  }
}

function recordCheckOutcomeTool(state: LearningRunState): AgentTool {
  return {
    name: 'record_check_outcome',
    label: 'Record check outcome',
    description:
      'When the learner answered the pending check question, record whether the answer was right (answered) or not (missed), with your reply to the learner.',
    parameters: {
      ...looseObject,
      properties: {
        outcome: { type: 'string', enum: ['answered', 'missed'] },
        text: { type: 'string' },
      },
    },
    execute: async (_id, params) => {
      state.sawToolCall = true
      if (state.mode !== 'normal' || !state.pendingCheck) {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      const outcome = readParam(params, 'outcome')
      const text = nonBlank(readParam(params, 'text'))
      if ((outcome !== 'answered' && outcome !== 'missed') || text === undefined) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      if (outcome === 'missed') {
        state.effects.push({ kind: 'answered-check', outcome })
      }
      state.replyText = text
      return textResult(text)
    },
  }
}

function reviseFocusTool(state: LearningRunState): AgentTool {
  return {
    name: 'revise_focus',
    label: 'Revise Focus claims',
    description:
      'After a successful challenge of the Focus claim under discussion, replace Focus claims (remove or narrow unsupported ones; mark uncertain when evidence is ambiguous). Set nextStep to null to withdraw a recommendation that relied on a removed claim.',
    parameters: {
      ...looseObject,
      properties: {
        claims: { type: 'array' },
        nextStep: {},
      },
    },
    execute: async (_id, params) => {
      state.sawToolCall = true
      if (state.mode !== 'normal' || !state.allowFocusRevise) {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      const claims = readParam(params, 'claims')
      if (!Array.isArray(claims)) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      const nextStep = readParam(params, 'nextStep')
      state.effects.push({
        kind: 'focus-revise',
        claims,
        ...(nextStep !== undefined ? { nextStep } : {}),
      })
      return textResult('Focus interpretation revised.')
    },
  }
}

function dialCatalog(): string {
  return DIAL_ORDER.map((dial) => {
    const spec = TEACHING_DIALS[dial]
    return `${dial}: ${spec.levels.join(' | ')}`
  }).join('; ')
}

function teachingNoteTool(state: LearningRunState): AgentTool {
  return {
    name: TEACHING_NOTE_TOOL,
    label: 'Record teaching note',
    description: `At most one per turn; still reply to the learner in text. The learner sees a "Noted" cue with undo; invalid notes are dropped. kind "override": only when the learner explicitly asks for a lasting change to how you teach ("from now on…", "always…", "in this Project…", "in every chat…"); never for a one-off request about this turn. Quote the learner's own words exactly in quote, including any words that say where it applies, and give text: one short paraphrase of the request (at most 90 characters). Set dial and level when a Teaching dial level matches the request; otherwise leave both out. Where it applies follows the learner's words: "in this Project/chat" sets a Learner override here (needs a dial), "in every chat"/"across all chats"/"everywhere" adds a Stated preference to the Learner profile, and with no place named the learner is asked to choose before anything is saved. Dials and levels: ${dialCatalog()}. ${PROFILE_NOTE_GUIDANCE}`,
    parameters: {
      ...looseObject,
      properties: {
        kind: { type: 'string', enum: ['override', ...PROFILE_NOTE_KINDS] },
        dial: { type: 'string', enum: [...DIAL_ORDER] },
        level: { type: 'string' },
        tag: { type: 'string' },
        quote: { type: 'string' },
        ...PROFILE_NOTE_PROPERTIES,
      },
    },
    execute: async (_id, params) => {
      if (!state.allowTeachingNote) {
        return textResult(ERR_WRONG_MODE, { isError: true })
      }
      if (state.effects.some((effect) => effect.kind === 'teaching-note')) {
        return textResult(ERR_ONE_NOTE, { isError: true })
      }
      const kind = nonBlank(readParam(params, 'kind'))
      if (isProfileNoteKind(kind)) {
        const note = parseProfileNote(params, randomUUID())
        if (note === undefined) return textResult(ERR_MALFORMED, { isError: true })
        state.effects.push({ kind: 'teaching-note', note })
        return textResult('Noted.')
      }
      const dial = nonBlank(readParam(params, 'dial'))
      const level = nonBlank(readParam(params, 'level'))
      const quote = nonBlank(readParam(params, 'quote'))
      const tag = nonBlank(readParam(params, 'tag'))
      const text = nonBlank(readParam(params, 'text'))
      if (
        kind !== 'override' ||
        quote === undefined ||
        (dial === undefined) !== (level === undefined)
      ) {
        return textResult(ERR_MALFORMED, { isError: true })
      }
      state.effects.push({
        kind: 'teaching-note',
        note: {
          kind: 'override',
          id: randomUUID(),
          quote,
          ...(dial !== undefined && level !== undefined ? { dial, level } : {}),
          ...(tag !== undefined ? { tag } : {}),
          ...(text !== undefined ? { text } : {}),
        },
      })
      return textResult('Noted.')
    },
  }
}

function withTeachingNote(state: LearningRunState, tools: AgentTool[]): AgentTool[] {
  return state.allowTeachingNote ? [...tools, teachingNoteTool(state)] : tools
}

function toolsForMode(state: LearningRunState): AgentTool[] {
  switch (state.mode) {
    case 'normal': {
      const tools = [
        askCheckQuestionTool(state),
        askPredictionCheckTool(state),
        correctFeedbackTool(state),
      ]
      if (state.pendingCheck) {
        tools.push(recordCheckOutcomeTool(state))
      }
      if (state.allowFocusRevise) {
        tools.push(reviseFocusTool(state))
      }
      return withTeachingNote(state, tools)
    }
    case 'problem':
      return [proposePracticeProblemTool(state)]
    case 'feedback':
      return [giveAttemptFeedbackTool(state)]
    case 'help':
      return withTeachingNote(state, [
        offerHintTool(state),
        recordClarificationTool(state),
        markSolutionSeenTool(state),
      ])
  }
}

function createLearningRunState(
  mode: TeachingTurnMode,
  expectedAttemptId?: string,
  problemId?: string,
  offeredPassageIds?: ReadonlySet<string>,
  allowFocusRevise = false,
  pendingCheck = false,
  allowTeachingNote = false,
  runner?: PracticeRunner,
  formatPlan?: FormatPlan,
): LearningRunState {
  return {
    mode,
    effects: [],
    replyText: undefined,
    practice: undefined,
    sawToolCall: false,
    expectedAttemptId,
    problemId,
    offeredPassageIds: offeredPassageIds ?? new Set(),
    allowFocusRevise,
    pendingCheck,
    allowTeachingNote,
    runner,
    ...(formatPlan !== undefined ? { formatPlan } : {}),
  }
}

export { createLearningRunState, toolsForMode, ERR_MALFORMED, ERR_WRONG_MODE, TEACHING_NOTE_TOOL }
export type { LearningRunState }
