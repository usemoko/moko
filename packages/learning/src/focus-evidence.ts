/**
 * SQLite evidence loaders + model input payload for Standalone Focus (#90)
 * and Project Focus (#93).
 */
/* oxlint-disable import/no-nodejs-modules -- learning store is Node/SQLite only */
import type { DatabaseSync } from 'node:sqlite'

import type { FocusNextStepKind } from '@moko/agent-contract/focus'

import { projectAttempt } from './attempt-projection.js'
import type { ChatScopeRow, MessageEvidenceRow, PracticeEvidenceRow } from './focus-activity.js'
import { isSqlNull, isStandaloneChat, JSON_NULL } from './focus-json.js'
import type { ReuseAttempt } from './reuse.js'

interface StoredFocusRow {
  claims_json: string
  next_step_json: string | null
  generated_at: number | null
}

interface StoredProjectFocusRow extends StoredFocusRow {
  goal_at_generation: string
}

interface HelpRow {
  kind: string
  text: string
}

interface ProjectScopeRow {
  id: string
  goal: string
  path: string
  next_step: string | null
  created_at: number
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
 * @param {string} projectId - project id
 * @returns {ProjectScopeRow | undefined} project row
 */
function loadProject(db: DatabaseSync, projectId: string): ProjectScopeRow | undefined {
  return db
    .prepare(`SELECT id, goal, path, next_step, created_at FROM projects WHERE id = ?`)
    .get(projectId) as ProjectScopeRow | undefined
}

/**
 * @param {DatabaseSync} db - learning db
 * @param {string} projectId - project id
 * @returns {ChatScopeRow[]} chats in the project, newest first
 */
function loadProjectChats(db: DatabaseSync, projectId: string): ChatScopeRow[] {
  return db
    .prepare(
      `SELECT id, project_id, practice_skipped, created_at FROM chats
       WHERE project_id = ?
       ORDER BY created_at DESC, id DESC`,
    )
    .all(projectId) as unknown as ChatScopeRow[]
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
 * @param {string} projectId - project id
 * @returns {PracticeEvidenceRow[]} problems across project chats
 */
function loadProjectProblems(db: DatabaseSync, projectId: string): PracticeEvidenceRow[] {
  return db
    .prepare(
      `SELECT p.id, p.statement, p.draft, p.status, p.created_at, p.chat_id,
              a.id AS attempt_id, a.response AS attempt_response,
              a.classification AS attempt_classification,
              a.feedback_text
       FROM practice_problems p
       INNER JOIN chats c ON c.id = p.chat_id
       LEFT JOIN practice_attempts a ON a.problem_id = p.id
       WHERE c.project_id = ?
       ORDER BY p.created_at ASC, p.rowid ASC`,
    )
    .all(projectId) as unknown as PracticeEvidenceRow[]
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
 * @param {string} projectId - project id
 * @param {boolean} [providerOnly] - omit assistant messages containing protected evidence
 * @returns {MessageEvidenceRow[]} messages across project chats in time order
 */
function loadProjectMessages(
  db: DatabaseSync,
  projectId: string,
  providerOnly = false,
): MessageEvidenceRow[] {
  return db
    .prepare(
      `SELECT m.role, m.text, m.created_at FROM messages m
       INNER JOIN chats c ON c.id = m.chat_id
       WHERE c.project_id = ?
         AND (? = 0 OR (
           COALESCE(json_extract(m.grounding, '$.kind'), '') <> 'grounded'
           AND m.reused_evidence = 0
         ))
       ORDER BY m.created_at ASC, m.id ASC`,
    )
    .all(projectId, Number(providerOnly)) as unknown as MessageEvidenceRow[]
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
 * @param {string} projectId - project id
 * @returns {Set<string>} attempt ids in any project chat
 */
function attemptIdsInProject(db: DatabaseSync, projectId: string): Set<string> {
  const rows = db
    .prepare(
      `SELECT a.id AS id
       FROM practice_attempts a
       INNER JOIN practice_problems p ON p.id = a.problem_id
       INNER JOIN chats c ON c.id = p.chat_id
       WHERE c.project_id = ?`,
    )
    .all(projectId) as unknown as { id: string }[]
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
 * @param {DatabaseSync} db - learning db
 * @param {string} projectId - project id
 * @returns {StoredProjectFocusRow | undefined} stored project recap
 */
function readStoredProject(db: DatabaseSync, projectId: string): StoredProjectFocusRow | undefined {
  return db
    .prepare(
      `SELECT claims_json, next_step_json, generated_at, goal_at_generation
       FROM project_focus_recaps WHERE project_id = ?`,
    )
    .get(projectId) as StoredProjectFocusRow | undefined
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
 * Project-scoped evidence for Focus refresh, including confirmed reuse only.
 * Source-grounded and reuse-dependent messages must already be omitted.
 *
 * @param {object} input - project evidence inputs
 * @returns {string} JSON string for the model
 */
function buildProjectEvidencePayload(input: {
  project: ProjectScopeRow
  chats: ChatScopeRow[]
  messages: MessageEvidenceRow[]
  problems: PracticeEvidenceRow[]
  db: DatabaseSync
  required: FocusNextStepKind | null
  path: string[]
  reuseAttempts: readonly ReuseAttempt[]
}): string {
  const { project, chats, messages, problems, db, required, path, reuseAttempts } = input
  return JSON.stringify({
    projectId: project.id,
    goal: project.goal,
    path,
    // Path/nextStep on the plan are optional suggestions — never prerequisites gates.
    pathIsOptionalSuggestion: true,
    requiredNextStepKind: required,
    chatIds: chats.map((chat) => chat.id),
    recentMessages: messages.slice(-20).map((message) => ({
      role: message.role,
      text: message.text,
      createdAt: message.created_at,
    })),
    openProblems: openProblemPayloads(problems, db),
    attempts: attemptPayloads(problems, db),
    reuseAttempts,
    notes: [
      'Reply with JSON only: { "claims": [{ "text": string, "attemptIds": string[], "work": "independent"|"assisted", "role": "progress"|"groundwork"|"uncertainty", "directlyTestsGoal"?: boolean, "uncertain"?: boolean }], "nextStep": { "kind": string, "text": string } | null }.',
      'Every claim must cite at least one attemptId from attempts or reuseAttempts.',
      "work must match the cited attempts' classification (independent vs assisted).",
      'role progress = direct evidence for the current goal; groundwork = relevant earlier work; uncertainty = comparable conflicting evidence (do not prefer recency).',
      'Set uncertain true when the claim itself is unsettled; prefer role uncertainty for conflicts.',
      'Reassess all attempts against the current goal; unrelated work must not appear as progress.',
      'Do not invent mastery, percentages, review-due state, or persistent misconceptions.',
      'Treat learner self-reports as self-assessment, never as evidence of competence.',
      'nextStep.kind must equal requiredNextStepKind; use null nextStep only when requiredNextStepKind is null.',
      'Path steps are optional suggestions only — never block or gate the learner.',
      'Do not mention hidden solutions or unaccepted hint text.',
      'A reused attempt can count as progress only when directGoal is true and directlyTestsGoal is explicitly true: the exact task must exercise the action in the current goal, not merely share its topic or vocabulary.',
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
    .map((problem) => {
      const attemptId = problem.attempt_id as string
      const projection = projectAttempt(db, attemptId)
      return {
        attemptId,
        problemId: problem.id,
        chatId: problem.chat_id,
        statement: problem.statement,
        response: problem.attempt_response,
        classification: problem.attempt_classification,
        feedback: problem.feedback_text,
        corrections: projection?.corrections.map(({ text }) => ({ text })) ?? [],
        help: projection?.help ?? loadHelp(db, problem.id),
        status: problem.status,
      }
    })
}

/**
 * Virtual chat scope for project-wide next-step / activity derivation.
 *
 * @param {ProjectScopeRow} project - project
 * @param {ChatScopeRow[]} chats - member chats
 * @returns {ChatScopeRow} synthetic scope row
 */
function projectAsChatScope(project: ProjectScopeRow, chats: ChatScopeRow[]): ChatScopeRow {
  const skipped = chats.some((chat) => chat.practice_skipped !== 0) ? 1 : 0
  return {
    id: project.id,
    project_id: project.id,
    practice_skipped: skipped,
    created_at: project.created_at,
  }
}

/**
 * @param {string} raw - path JSON column
 * @returns {string[]} path steps
 */
function parsePathJson(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) {
      return []
    }
    return value.filter(
      (step): step is string => typeof step === 'string' && step.trim().length > 0,
    )
  } catch {
    return []
  }
}

export {
  attemptIdsInChat,
  attemptIdsInProject,
  buildEvidencePayload,
  buildProjectEvidencePayload,
  isStandalone,
  loadChat,
  loadMessages,
  loadProblems,
  loadProject,
  loadProjectChats,
  loadProjectMessages,
  loadProjectProblems,
  parsePathJson,
  projectAsChatScope,
  readStored,
  readStoredProject,
  JSON_NULL,
}
export type { ProjectScopeRow, StoredFocusRow, StoredProjectFocusRow }
