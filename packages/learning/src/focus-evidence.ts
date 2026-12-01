/**
 * SQLite evidence loaders + model input payload for Standalone Focus (#90).
 */
/* oxlint-disable import/no-nodejs-modules -- learning store is Node/SQLite only */
import type { DatabaseSync } from 'node:sqlite'

import type { FocusNextStepKind } from '@moko/agent-contract/focus'

import type { ChatScopeRow, MessageEvidenceRow, PracticeEvidenceRow } from './focus-activity.js'
import { isSqlNull, isStandaloneChat } from './focus-json.js'

interface StoredFocusRow {
  claims_json: string
  next_step_json: string | null
  generated_at: number | null
}

interface HelpRow {
  kind: string
  text: string
}

/**
 * @param {DatabaseSync} db - learning db
 * @param {string} chatId - chat id
 * @returns {ChatScopeRow | undefined} chat scope row
 */
function loadChat(db: DatabaseSync, chatId: string): ChatScopeRow | undefined {
  return db
    .prepare(`SELECT id, project_id, practice_skipped, created_at FROM chats WHERE id = ?`)
    .get(chatId) as ChatScopeRow | undefined
}

/**
 * @param {DatabaseSync} db - learning db
 * @param {string} chatId - chat id
 * @returns {PracticeEvidenceRow[]} practice evidence ordered by creation
 */
function loadProblems(db: DatabaseSync, chatId: string): PracticeEvidenceRow[] {
  return db
    .prepare(
      `SELECT p.id, p.statement, p.draft, p.status, p.created_at,
              a.id AS attempt_id, a.response AS attempt_response,
              a.classification AS attempt_classification,
              a.feedback_text
       FROM practice_problems p
       LEFT JOIN practice_attempts a ON a.problem_id = p.id
       WHERE p.chat_id = ?
       ORDER BY p.created_at ASC, p.rowid ASC`,
    )
    .all(chatId) as unknown as PracticeEvidenceRow[]
}

/**
 * @param {DatabaseSync} db - learning db
 * @param {string} chatId - chat id
 * @returns {MessageEvidenceRow[]} messages in order
 */
function loadMessages(db: DatabaseSync, chatId: string): MessageEvidenceRow[] {
  return db
    .prepare(`SELECT role, text, created_at FROM messages WHERE chat_id = ? ORDER BY id ASC`)
    .all(chatId) as unknown as MessageEvidenceRow[]
}

/**
 * @param {DatabaseSync} db - learning db
 * @param {string} problemId - problem id
 * @returns {HelpRow[]} accepted help rows
 */
function loadHelp(db: DatabaseSync, problemId: string): HelpRow[] {
  return db
    .prepare(`SELECT kind, text FROM practice_help WHERE problem_id = ? ORDER BY id ASC`)
    .all(problemId) as unknown as HelpRow[]
}

/**
 * @param {DatabaseSync} db - learning db
 * @param {string} chatId - chat id
 * @returns {Set<string>} attempt ids belonging to the chat
 */
function attemptIdsInChat(db: DatabaseSync, chatId: string): Set<string> {
  const rows = db
    .prepare(
      `SELECT a.id AS id
       FROM practice_attempts a
       INNER JOIN practice_problems p ON p.id = a.problem_id
       WHERE p.chat_id = ?`,
    )
    .all(chatId) as unknown as { id: string }[]
  return new Set(rows.map((row) => row.id))
}

/**
 * @param {DatabaseSync} db - learning db
 * @param {string} chatId - chat id
 * @returns {StoredFocusRow | undefined} stored recap row
 */
function readStored(db: DatabaseSync, chatId: string): StoredFocusRow | undefined {
  return db
    .prepare(`SELECT claims_json, next_step_json, generated_at FROM focus_recaps WHERE chat_id = ?`)
    .get(chatId) as StoredFocusRow | undefined
}

/**
 * @param {ChatScopeRow} row - chat row
 * @returns {boolean} true when chat is Standalone (no project)
 */
function isStandalone(row: ChatScopeRow): boolean {
  return isStandaloneChat(row)
}

/**
 * Build model evidence JSON (no hidden solutions).
 *
 * @param {object} input - evidence inputs
 * @returns {string} JSON string for the model user message
 */
function buildEvidencePayload(input: {
  chatId: string
  chat: ChatScopeRow
  messages: MessageEvidenceRow[]
  problems: PracticeEvidenceRow[]
  db: DatabaseSync
  required: FocusNextStepKind | null
}): string {
  const { chatId, chat, messages, problems, db, required } = input
  return JSON.stringify({
    chatId,
    practiceSkipped: chat.practice_skipped !== 0,
    requiredNextStepKind: required,
    recentMessages: messages.slice(-12).map((message) => ({
      role: message.role,
      text: message.text,
      createdAt: message.created_at,
    })),
    openProblems: openProblemPayloads(problems, db),
    attempts: attemptPayloads(problems, db),
    notes: [
      'Reply with JSON only: { "claims": [{ "text": string, "attemptIds": string[] }], "nextStep": { "kind": string, "text": string } | null }.',
      'Every claim must cite at least one attemptId from attempts.',
      'Do not invent mastery, percentages, review-due state, or persistent misconceptions.',
      'Treat learner self-reports as self-assessment, never as evidence of competence.',
      'nextStep.kind must equal requiredNextStepKind; use null nextStep only when requiredNextStepKind is null.',
      'Do not mention hidden solutions or unaccepted hint text.',
    ],
  })
}

/**
 * @param {PracticeEvidenceRow[]} problems - problems
 * @param {DatabaseSync} db - db
 * @returns {object[]} open problem payloads
 */
function openProblemPayloads(problems: PracticeEvidenceRow[], db: DatabaseSync) {
  return problems
    .filter((problem) => problem.status === 'active' || problem.status === 'left')
    .map((problem) => ({
      problemId: problem.id,
      statement: problem.statement,
      draft: problem.draft,
      status: problem.status,
      help: loadHelp(db, problem.id),
    }))
}

/**
 * @param {PracticeEvidenceRow[]} problems - problems
 * @param {DatabaseSync} db - db
 * @returns {object[]} attempt payloads
 */
function attemptPayloads(problems: PracticeEvidenceRow[], db: DatabaseSync) {
  return problems
    .filter((problem) => !isSqlNull(problem.attempt_id))
    .map((problem) => ({
      attemptId: problem.attempt_id,
      problemId: problem.id,
      statement: problem.statement,
      response: problem.attempt_response,
      classification: problem.attempt_classification,
      feedback: problem.feedback_text,
      help: loadHelp(db, problem.id),
      status: problem.status,
    }))
}

export {
  attemptIdsInChat,
  buildEvidencePayload,
  isStandalone,
  loadChat,
  loadMessages,
  loadProblems,
  readStored,
}
export type { StoredFocusRow }
