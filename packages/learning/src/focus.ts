/**
 * Focus store: Standalone (#90, #91) and Project (#93) interpretations —
 * attempt inspect, challenge revision, and Project-scope recaps.
 *
 * Wire via {@link createFocusStore} on the shared db; call {@link migrateFocus}
 * from the learning schema ladder (v6) and {@link migrateProjectFocus} (v10
 * immediately after #98 v9). #91 feedback_corrections is v11 after #93.
 */
/* oxlint-disable import/no-nodejs-modules -- learning store is Node/SQLite only */
import type { DatabaseSync } from 'node:sqlite'

import type {
  FocusAttemptInspect,
  FocusClaim,
  FocusModelOutput,
  FocusNextStep,
  FocusResponse,
  ProjectFocusClaim,
  ProjectFocusResponse,
} from '@moko/agent-contract/focus'

import { attemptChatId, projectAttempt } from './attempt-projection.js'
import type { ChatScopeRow, MessageEvidenceRow, PracticeEvidenceRow } from './focus-activity.js'
import {
  deriveActivity,
  hasExplicitRequest,
  hasSelfReport,
  requiredNextStepKind,
} from './focus-activity.js'
import {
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
} from './focus-evidence.js'
import { JSON_NULL } from './focus-json.js'
import {
  filterClaims,
  filterProjectClaims,
  parseModelReplyJson,
  parseNextStep,
  parseProjectModelReplyJson,
  parseStoredClaims,
  parseStoredNextStep,
  parseStoredProjectClaims,
} from './focus-model.js'

/** Attribution stamped when a refresh persists a valid interpretation. */
interface FocusAttribution {
  provider: string
  account: string
  model: string
}

interface FocusStore {
  /** Standalone chat recap; undefined when missing or Project-scoped. */
  readonly read: (chatId: string) => FocusResponse | undefined
  /**
   * JSON evidence + required next-step kind for the model. Undefined when the
   * chat is missing or not Standalone. Never includes hidden solutions.
   */
  readonly modelInput: (chatId: string) => string | undefined
  /**
   * Parse and persist model JSON. Returns undefined on success; a safe error
   * string when output is unusable (store unchanged).
   */
  readonly saveModelOutput: (
    chatId: string,
    rawJson: string,
    attribution: FocusAttribution,
  ) => string | undefined
  /** Project Focus offline recap; undefined when the project is missing. */
  readonly readProject: (projectId: string) => ProjectFocusResponse | undefined
  /**
   * Project evidence JSON + goal snapshot for refresh. Undefined when the
   * project is missing. Scope is this Project only (no cross-Project reuse
   * until #99). Caller must pass `goal` back into save so a mid-refresh goal
   * change cannot stamp claims under the new goal.
   */
  readonly modelInputProject: (projectId: string) => { evidence: string; goal: string } | undefined
  /**
   * Persist Project Focus model JSON for `expectedGoal`. Undefined on success;
   * error string when rejected (store unchanged), including when the live goal
   * no longer matches `expectedGoal`.
   */
  readonly saveProjectModelOutput: (
    projectId: string,
    rawJson: string,
    attribution: FocusAttribution,
    expectedGoal: string,
  ) => string | undefined
  /** Drop stored Project interpretation (e.g. after goal change). */
  readonly clearProject: (projectId: string) => void
  /**
   * Shared attempt projection for inspect/discuss (#91). Chat-scoped ownership.
   * Same shape {@link projectAttempt} — no solution/draft/sources/messages.
   */
  readonly inspectAttempt: (chatId: string, attemptId: string) => FocusAttemptInspect | undefined
  /**
   * Validate a Focus discuss reference: claim text + attempt ids must match a
   * stored claim on this Standalone chat. Returns claim + attempt projections
   * for the system prompt; undefined when out of scope or stale.
   */
  readonly resolveDiscussion: (
    chatId: string,
    reference: { claimText: string; attemptIds: string[] },
  ) => { claim: FocusClaim; attempts: FocusAttemptInspect[] } | undefined
  /**
   * Challenge revision: replace claims; nextStep may be null to withdraw a
   * recommendation. Never mutates attempts, help, or original feedback.
   */
  readonly reviseFromChallenge: (
    chatId: string,
    rawJson: string,
    attribution: FocusAttribution,
  ) => string | undefined
}

/**
 * Creates focus_recaps. Run once from the learning user_version ladder.
 *
 * @param {DatabaseSync} db - learning database
 * @returns {void}
 */
function migrateFocus(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE focus_recaps (
      chat_id TEXT PRIMARY KEY NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      claims_json TEXT NOT NULL,
      next_step_json TEXT,
      generated_at INTEGER,
      provider TEXT,
      account TEXT,
      model TEXT
    );
  `)
}

/**
 * Project Focus recaps (#93). Integrate as user_version 11 after #98 (9) and
 * #91 (10); this branch appends as the next ladder step without blank pads.
 *
 * @param {DatabaseSync} db - learning database
 * @returns {void}
 */
function migrateProjectFocus(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE project_focus_recaps (
      project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      claims_json TEXT NOT NULL,
      next_step_json TEXT,
      generated_at INTEGER,
      goal_at_generation TEXT NOT NULL,
      provider TEXT,
      account TEXT,
      model TEXT
    );
  `)
}

/**
 * Drop stale fresh-problem suggestions after practice skip without self-report.
 *
 * @param {ChatScopeRow} chat - chat row
 * @param {MessageEvidenceRow[]} messages - messages
 * @param {FocusNextStep | null} nextStep - stored step
 * @returns {FocusNextStep | null} scrubbed step
 */
function scrubStoredNextStep(
  chat: ChatScopeRow,
  messages: MessageEvidenceRow[],
  nextStep: FocusNextStep | null,
): FocusNextStep | null {
  if (
    nextStep?.kind === 'fresh-problem' &&
    chat.practice_skipped !== 0 &&
    !hasSelfReport(messages) &&
    !hasExplicitRequest(messages)
  ) {
    return JSON_NULL
  }
  return nextStep
}

/**
 * @param {DatabaseSync} db - learning database
 * @param {string} chatId - chat id
 * @returns {FocusResponse | undefined} offline recap
 */
function readFocus(db: DatabaseSync, chatId: string): FocusResponse | undefined {
  const chat = loadChat(db, chatId)
  if (chat === undefined || !isStandalone(chat)) {
    return
  }
  const messages = loadMessages(db, chatId)
  const problems = loadProblems(db, chatId)
  const stored = readStored(db, chatId)
  const claims = stored
    ? filterClaims(parseStoredClaims(stored.claims_json), attemptIdsInChat(db, chatId))
    : []
  const storedStep = stored ? parseStoredNextStep(stored.next_step_json) : JSON_NULL
  return {
    focus: {
      chatId,
      activity: deriveActivity(chat, messages, problems),
      claims,
      nextStep: scrubStoredNextStep(chat, messages, storedStep),
      generatedAt: stored?.generated_at ?? JSON_NULL,
    },
  }
}

/**
 * @param {DatabaseSync} db - learning database
 * @param {string} chatId - chat id
 * @returns {string | undefined} model evidence JSON
 */
function modelInputForChat(db: DatabaseSync, chatId: string): string | undefined {
  const chat = loadChat(db, chatId)
  if (chat === undefined || !isStandalone(chat)) {
    return
  }
  const messages = loadMessages(db, chatId)
  const problems = loadProblems(db, chatId)
  return buildEvidencePayload({
    chatId,
    chat,
    messages,
    problems,
    db,
    required: requiredNextStepKind(chat, messages, problems),
  })
}

/**
 * @param {object} input - persist args
 * @returns {void}
 */
function persistFocusRecap(input: {
  db: DatabaseSync
  chatId: string
  claims: FocusClaim[]
  nextStep: FocusNextStep | null
  attribution: FocusAttribution
}): void {
  const { db, chatId, claims, nextStep, attribution } = input
  db.prepare(
    `INSERT INTO focus_recaps (chat_id, claims_json, next_step_json, generated_at, provider, account, model)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(chat_id) DO UPDATE SET
       claims_json = excluded.claims_json,
       next_step_json = excluded.next_step_json,
       generated_at = excluded.generated_at,
       provider = excluded.provider,
       account = excluded.account,
       model = excluded.model`,
  ).run(
    chatId,
    JSON.stringify(claims),
    nextStep === JSON_NULL ? JSON_NULL : JSON.stringify(nextStep),
    Date.now(),
    attribution.provider,
    attribution.account,
    attribution.model,
  )
}

/**
 * @param {object} input - validated model + chat context
 * @returns {string | undefined} error when next step rejects
 */
function commitValidatedOutput(input: {
  db: DatabaseSync
  chatId: string
  chat: ChatScopeRow
  model: FocusModelOutput
  attribution: FocusAttribution
}): string | undefined {
  const { db, chatId, chat, model, attribution } = input
  const nextStep = parseNextStep(
    model.nextStep ?? JSON_NULL,
    requiredNextStepKind(chat, loadMessages(db, chatId), loadProblems(db, chatId)),
  )
  if (nextStep === undefined) {
    return 'Focus next step did not match the required kind.'
  }
  persistFocusRecap({
    db,
    chatId,
    claims: filterClaims(model.claims, attemptIdsInChat(db, chatId)),
    nextStep,
    attribution,
  })
}

/**
 * @param {object} input - save args
 * @returns {string | undefined} error string or undefined on success
 */
function saveFocusModelOutput(input: {
  db: DatabaseSync
  chatId: string
  rawJson: string
  attribution: FocusAttribution
}): string | undefined {
  const { db, chatId, rawJson, attribution } = input
  const chat = loadChat(db, chatId)
  if (chat === undefined || !isStandalone(chat)) {
    return 'Focus is only available for Standalone chats.'
  }
  const parsed = parseModelReplyJson(rawJson)
  if (!parsed.ok) {
    return parsed.error
  }
  return commitValidatedOutput({ db, chatId, chat, model: parsed.value, attribution })
}

/**
 * @param {DatabaseSync} db - db
 * @param {string} projectId - project id
 * @returns {ProjectFocusResponse | undefined} offline project recap
 */

/**
 * @param {PracticeEvidenceRow[]} problems - problems
 * @returns {Map<string, 'independent' | 'assisted'>} attempt work
 */
function attemptWorkMap(problems: PracticeEvidenceRow[]): Map<string, 'independent' | 'assisted'> {
  const map = new Map<string, 'independent' | 'assisted'>()
  for (const problem of problems) {
    if (
      problem.attempt_id &&
      (problem.attempt_classification === 'independent' ||
        problem.attempt_classification === 'assisted')
    ) {
      map.set(problem.attempt_id, problem.attempt_classification)
    }
  }
  return map
}

function readProjectFocus(db: DatabaseSync, projectId: string): ProjectFocusResponse | undefined {
  const project = loadProject(db, projectId)
  if (project === undefined) {
    return
  }
  const chats = loadProjectChats(db, projectId)
  const messages = loadProjectMessages(db, projectId)
  const problems = loadProjectProblems(db, projectId)
  const scope = projectAsChatScope(project, chats)
  const stored = readStoredProject(db, projectId)
  // Goal change: drop prior interpretation until a refresh reassesses.
  const goalMatches = stored !== undefined && stored.goal_at_generation === project.goal
  const claims =
    stored && goalMatches
      ? filterProjectClaims(
          parseStoredProjectClaims(stored.claims_json),
          attemptIdsInProject(db, projectId),
          attemptWorkMap(problems),
        )
      : []
  const storedStep = stored && goalMatches ? parseStoredNextStep(stored.next_step_json) : JSON_NULL
  return {
    focus: {
      projectId,
      goal: project.goal,
      activity: deriveActivity(scope, messages, problems),
      claims,
      nextStep: scrubStoredNextStep(scope, messages, storedStep),
      generatedAt: stored && goalMatches ? (stored.generated_at ?? JSON_NULL) : JSON_NULL,
    },
  }
}

/**
 * @param {DatabaseSync} db - db
 * @param {string} projectId - project id
 * @returns {{ evidence: string; goal: string } | undefined} evidence + goal snapshot
 */
function modelInputForProject(
  db: DatabaseSync,
  projectId: string,
): { evidence: string; goal: string } | undefined {
  const project = loadProject(db, projectId)
  if (project === undefined) {
    return
  }
  const chats = loadProjectChats(db, projectId)
  const messages = loadProjectMessages(db, projectId)
  const problems = loadProjectProblems(db, projectId)
  const scope = projectAsChatScope(project, chats)
  return {
    goal: project.goal,
    evidence: buildProjectEvidencePayload({
      project,
      chats,
      messages,
      problems,
      db,
      required: requiredNextStepKind(scope, messages, problems),
      path: parsePathJson(project.path),
    }),
  }
}

/**
 * @param {object} input - persist project recap
 * @returns {void}
 */
function persistProjectFocusRecap(input: {
  db: DatabaseSync
  projectId: string
  goal: string
  claims: ProjectFocusClaim[]
  nextStep: FocusNextStep | null
  attribution: FocusAttribution
}): void {
  const { db, projectId, goal, claims, nextStep, attribution } = input
  db.prepare(
    `INSERT INTO project_focus_recaps (
       project_id, claims_json, next_step_json, generated_at, goal_at_generation, provider, account, model
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id) DO UPDATE SET
       claims_json = excluded.claims_json,
       next_step_json = excluded.next_step_json,
       generated_at = excluded.generated_at,
       goal_at_generation = excluded.goal_at_generation,
       provider = excluded.provider,
       account = excluded.account,
       model = excluded.model`,
  ).run(
    projectId,
    JSON.stringify(claims),
    nextStep === JSON_NULL ? JSON_NULL : JSON.stringify(nextStep),
    Date.now(),
    goal,
    attribution.provider,
    attribution.account,
    attribution.model,
  )
}

/**
 * @param {object} input - save project model output
 * @returns {string | undefined} error or undefined
 */
function saveProjectFocusModelOutput(input: {
  db: DatabaseSync
  projectId: string
  rawJson: string
  attribution: FocusAttribution
  expectedGoal: string
}): string | undefined {
  const { db, projectId, rawJson, attribution, expectedGoal } = input
  const project = loadProject(db, projectId)
  if (project === undefined) {
    return 'unknown project'
  }
  // Evidence was built for expectedGoal; never stamp under a newer goal.
  if (project.goal !== expectedGoal) {
    return 'Project goal changed during Focus refresh.'
  }
  const parsed = parseProjectModelReplyJson(rawJson)
  if (!parsed.ok) {
    return parsed.error
  }
  const chats = loadProjectChats(db, projectId)
  const messages = loadProjectMessages(db, projectId)
  const problems = loadProjectProblems(db, projectId)
  const scope = projectAsChatScope(project, chats)
  const nextStep = parseNextStep(
    parsed.value.nextStep ?? JSON_NULL,
    requiredNextStepKind(scope, messages, problems),
  )
  if (nextStep === undefined) {
    return 'Focus next step did not match the required kind.'
  }
  persistProjectFocusRecap({
    db,
    projectId,
    goal: expectedGoal,
    claims: filterProjectClaims(
      parsed.value.claims,
      attemptIdsInProject(db, projectId),
      attemptWorkMap(problems),
    ),
    nextStep,
    attribution,
  })
}

/**
 * Chat-scoped attempt inspect using the shared projection.
 *
 * @param {DatabaseSync} db - learning database
 * @param {string} chatId - Standalone chat id
 * @param {string} attemptId - attempt id
 * @returns {FocusAttemptInspect | undefined} projection when owned by chat
 */
function inspectAttemptForChat(
  db: DatabaseSync,
  chatId: string,
  attemptId: string,
): FocusAttemptInspect | undefined {
  const chat = loadChat(db, chatId)
  if (chat === undefined || !isStandalone(chat)) {
    return
  }
  if (attemptChatId(db, attemptId) !== chatId) {
    return
  }
  return projectAttempt(db, attemptId)
}

/**
 * Match attempt id multisets (order-insensitive).
 *
 * @param {string[]} left - first id list
 * @param {string[]} right - second id list
 * @returns {boolean} same members and counts
 */
function sameAttemptIds(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false
  }
  const counts = new Map<string, number>()
  for (const id of left) {
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  for (const id of right) {
    const next = (counts.get(id) ?? 0) - 1
    if (next < 0) {
      return false
    }
    counts.set(id, next)
  }
  return true
}

/**
 * Resolve a Focus discuss reference against the stored recap + attempt ownership.
 *
 * @param {DatabaseSync} db - learning database
 * @param {string} chatId - Standalone chat id
 * @param {{ claimText: string; attemptIds: string[] }} reference - client reference
 * @returns {{ claim: FocusClaim; attempts: FocusAttemptInspect[] } | undefined} context
 */
function resolveDiscussionForChat(
  db: DatabaseSync,
  chatId: string,
  reference: { claimText: string; attemptIds: string[] },
): { claim: FocusClaim; attempts: FocusAttemptInspect[] } | undefined {
  const recap = readFocus(db, chatId)
  if (recap === undefined) {
    return
  }
  const claim = recap.focus.claims.find(
    (entry) =>
      entry.text === reference.claimText && sameAttemptIds(entry.attemptIds, reference.attemptIds),
  )
  if (claim === undefined) {
    return
  }
  const attempts: FocusAttemptInspect[] = []
  for (const attemptId of claim.attemptIds) {
    const projection = inspectAttemptForChat(db, chatId, attemptId)
    if (projection === undefined) {
      return
    }
    attempts.push(projection)
  }
  return { claim, attempts }
}

/**
 * Challenge revision: claims filtered; nextStep null always allowed (withdraw).
 * Non-null nextStep still must match the locally required kind when one exists.
 *
 * @param {object} input - revise args
 * @returns {string | undefined} error or undefined on success
 */
function reviseFocusFromChallenge(input: {
  db: DatabaseSync
  chatId: string
  rawJson: string
  attribution: FocusAttribution
}): string | undefined {
  const { db, chatId, rawJson, attribution } = input
  const chat = loadChat(db, chatId)
  if (chat === undefined || !isStandalone(chat)) {
    return 'Focus is only available for Standalone chats.'
  }
  const parsed = parseModelReplyJson(rawJson)
  if (!parsed.ok) {
    return parsed.error
  }
  const required = requiredNextStepKind(chat, loadMessages(db, chatId), loadProblems(db, chatId))
  const rawStep = parsed.value.nextStep ?? JSON_NULL
  let nextStep: FocusNextStep | null
  if (rawStep === JSON_NULL || rawStep === undefined) {
    nextStep = JSON_NULL
  } else {
    const matched = parseNextStep(rawStep, required)
    if (matched === undefined) {
      return 'Focus next step did not match the required kind.'
    }
    nextStep = matched
  }
  persistFocusRecap({
    db,
    chatId,
    claims: filterClaims(parsed.value.claims, attemptIdsInChat(db, chatId)),
    nextStep,
    attribution,
  })
}

/**
 * @param {DatabaseSync} db - db
 * @param {string} projectId - project id
 * @returns {void}
 */
function clearProjectFocus(db: DatabaseSync, projectId: string): void {
  db.prepare(`DELETE FROM project_focus_recaps WHERE project_id = ?`).run(projectId)
}

/**
 * @param {DatabaseSync} db - learning database
 * @returns {FocusStore} focus store API
 */
function createFocusStore(db: DatabaseSync): FocusStore {
  return {
    read: (chatId) => readFocus(db, chatId),
    modelInput: (chatId) => modelInputForChat(db, chatId),
    saveModelOutput: (chatId, rawJson, attribution) =>
      saveFocusModelOutput({ db, chatId, rawJson, attribution }),
    readProject: (projectId) => readProjectFocus(db, projectId),
    modelInputProject: (projectId) => modelInputForProject(db, projectId),
    saveProjectModelOutput: (projectId, rawJson, attribution, expectedGoal) =>
      saveProjectFocusModelOutput({ db, projectId, rawJson, attribution, expectedGoal }),
    clearProject: (projectId) => clearProjectFocus(db, projectId),
    inspectAttempt: (chatId, attemptId) => inspectAttemptForChat(db, chatId, attemptId),
    resolveDiscussion: (chatId, reference) => resolveDiscussionForChat(db, chatId, reference),
    reviseFromChallenge: (chatId, rawJson, attribution) =>
      reviseFocusFromChallenge({ db, chatId, rawJson, attribution }),
  }
}

export { createFocusStore, migrateFocus, migrateProjectFocus }
export type { FocusAttribution, FocusStore }
