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

import { ProjectFocusNextStep } from '@moko/agent-contract/focus'
import type {
  FocusAttemptInspect,
  FocusClaim,
  FocusModelOutput,
  FocusNextStep,
  FocusNextStepKind,
  FocusResponse,
  ProjectFocusClaim,
  ProjectFocusNextStep as ProjectFocusNextStepType,
  ProjectFocusResponse,
} from '@moko/agent-contract/focus'

import { attemptChatId, projectAttempt } from './attempt-projection.js'
import type { ChatScopeRow, MessageEvidenceRow } from './focus-activity.js'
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
import type { ProjectAttemptEvidence } from './focus-model.js'
import { createReuseStore } from './reuse.js'
import type { ReuseAttempt, ReuseStore } from './reuse.js'

/** Attribution stamped when a refresh persists a valid interpretation. */
interface FocusAttribution {
  provider: string
  account: string
  model: string
}

interface ProjectFocusInput {
  evidence: string
  projectId: string
  goal: string
  required: FocusNextStepKind | null
  resumeChatId?: string
  attempts: ReadonlyMap<string, ProjectAttemptEvidence>
}

interface DiscussionReference {
  claimText: string
  attemptIds: string[]
}

interface ProjectDiscussion {
  claim: ProjectFocusClaim
  attempts: FocusAttemptInspect[]
  reuseDependencies: Pick<ReuseAttempt, 'attemptId' | 'originProjectId' | 'originProject'>[]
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
   * Project evidence JSON and its citation/goal snapshot. Only pass reuse
   * selected and approved for the recipient account.
   */
  readonly modelInputProject: (
    projectId: string,
    reuseAttempts?: readonly ReuseAttempt[],
  ) => ProjectFocusInput | undefined
  /**
   * Persist only against the evidence that went out, if the goal and all
   * dependencies are still live.
   */
  readonly saveProjectModelOutput: (
    projectId: string,
    rawJson: string,
    attribution: FocusAttribution,
    snapshot: ProjectFocusInput,
  ) => string | undefined
  /** Drop stored Project interpretation (e.g. after goal change). */
  readonly clearProject: (projectId: string) => void
  /**
   * Shared attempt projection for inspect/discuss (#91). Chat-scoped ownership.
   * Same shape {@link projectAttempt} — no solution/draft/sources/messages.
   */
  readonly inspectAttempt: (chatId: string, attemptId: string) => FocusAttemptInspect | undefined
  readonly inspectProjectAttempt: (
    projectId: string,
    attemptId: string,
  ) => FocusAttemptInspect | undefined
  /**
   * Validate a Focus discuss reference: claim text + attempt ids must match a
   * stored claim on this Standalone chat. Returns claim + attempt projections
   * for the system prompt; undefined when out of scope or stale.
   */
  readonly resolveDiscussion: (
    chatId: string,
    reference: { claimText: string; attemptIds: string[] },
  ) => { claim: FocusClaim; attempts: FocusAttemptInspect[] } | undefined
  readonly resolveProjectDiscussion: (
    projectId: string,
    reference: DiscussionReference,
  ) => ProjectDiscussion | undefined
  /**
   * Challenge revision replaces only the attached claim and withdraws its recommendation.
   */
  readonly reviseFromChallenge: (
    chatId: string,
    reference: DiscussionReference,
    rawJson: string,
    attribution: FocusAttribution,
  ) => string | undefined
  readonly reviseProjectFromChallenge: (
    projectId: string,
    reference: DiscussionReference,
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

function reusedAttemptEvidence(attempt: ReuseAttempt): ProjectAttemptEvidence {
  return {
    work: attempt.classification,
    reuse: {
      origin: {
        attemptId: attempt.attemptId,
        projectId: attempt.originProjectId,
        projectLabel: attempt.originProject,
      },
      directGoal: attempt.directGoal,
    },
  }
}

function readCurrentProjectInterpretation(
  db: DatabaseSync,
  reuse: ReuseStore,
  projectId: string,
  goal: string,
) {
  const stored = readStoredProject(db, projectId)
  if (stored === undefined || stored.goal_at_generation !== goal) return
  const ownAttempts = attemptIdsInProject(db, projectId)
  const dependencyIds = reuse.focusDependencyIds(projectId)
  const dependencies = new Set(dependencyIds)
  const claims = parseStoredProjectClaims(stored.claims_json).filter((claim) =>
    claim.attemptIds.every(
      (id) =>
        ownAttempts.has(id) ||
        (dependencies.has(id) && claim.reuseOrigins?.some((origin) => origin.attemptId === id)),
    ),
  )
  return { stored, ownAttempts, dependencyIds, claims }
}

function readProjectFocus(
  db: DatabaseSync,
  reuse: ReuseStore,
  projectId: string,
): ProjectFocusResponse | undefined {
  const project = loadProject(db, projectId)
  if (project === undefined) {
    return
  }
  const chats = loadProjectChats(db, projectId)
  const messages = loadProjectMessages(db, projectId)
  const problems = loadProjectProblems(db, projectId)
  const scope = projectAsChatScope(project, chats)
  const interpretation = readCurrentProjectInterpretation(db, reuse, projectId, project.goal)
  const stored = interpretation?.stored
  let storedStep: ProjectFocusNextStepType | null = null
  if (stored?.next_step_json) {
    try {
      const step = ProjectFocusNextStep(JSON.parse(stored.next_step_json))
      if ('kind' in step) storedStep = step
    } catch {
      // Ignore invalid or legacy stored steps.
    }
  }
  const latestProblem = problems.at(-1)
  if (
    storedStep?.kind === 'resume' &&
    (latestProblem?.chat_id !== storedStep.chatId ||
      (latestProblem.status !== 'active' && latestProblem.status !== 'left'))
  ) {
    storedStep = null
  }
  return {
    focus: {
      projectId,
      goal: project.goal,
      activity: deriveActivity(scope, messages, problems),
      claims: interpretation?.claims ?? [],
      nextStep: scrubStoredNextStep(scope, messages, storedStep) === null ? null : storedStep,
      generatedAt: stored?.generated_at ?? JSON_NULL,
    },
  }
}

function modelInputForProject(
  db: DatabaseSync,
  projectId: string,
  reuseAttempts: readonly ReuseAttempt[] = [],
): ProjectFocusInput | undefined {
  const project = loadProject(db, projectId)
  if (project === undefined) {
    return
  }
  const chats = loadProjectChats(db, projectId)
  const messages = loadProjectMessages(db, projectId, true)
  const problems = loadProjectProblems(db, projectId)
  const scope = projectAsChatScope(project, chats)
  const required = requiredNextStepKind(scope, messages, problems)
  const attempts = new Map<string, ProjectAttemptEvidence>()
  for (const problem of problems) {
    if (problem.attempt_id !== null && problem.attempt_classification !== null) {
      attempts.set(problem.attempt_id, { work: problem.attempt_classification })
    }
  }
  for (const attempt of reuseAttempts) {
    attempts.set(attempt.attemptId, reusedAttemptEvidence(attempt))
  }
  return {
    projectId,
    goal: project.goal,
    required,
    ...(required === 'resume' && problems.at(-1)?.chat_id !== undefined
      ? { resumeChatId: problems.at(-1)!.chat_id }
      : {}),
    attempts,
    evidence: buildProjectEvidencePayload({
      project,
      chats,
      messages,
      problems,
      db,
      required,
      path: parsePathJson(project.path),
      reuseAttempts,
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
  nextStep: ProjectFocusNextStepType | null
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

function transactProjectFocus(
  db: DatabaseSync,
  write: () => string | undefined,
): string | undefined {
  db.exec('SAVEPOINT project_focus_write')
  try {
    const error = write()
    if (error !== undefined) db.exec('ROLLBACK TO project_focus_write')
    return error
  } catch (error) {
    db.exec('ROLLBACK TO project_focus_write')
    throw error
  } finally {
    db.exec('RELEASE project_focus_write')
  }
}

/**
 * @param {object} input - save project model output
 * @returns {string | undefined} error or undefined
 */
function saveProjectFocusModelOutput(input: {
  db: DatabaseSync
  reuse: ReuseStore
  projectId: string
  rawJson: string
  attribution: FocusAttribution
  snapshot: ProjectFocusInput
}): string | undefined {
  const { db, reuse, projectId, rawJson, attribution, snapshot } = input
  const parsed = parseProjectModelReplyJson(rawJson)
  if (!parsed.ok) {
    return parsed.error
  }
  const parsedStep = parseNextStep(parsed.value.nextStep ?? JSON_NULL, snapshot.required)
  if (parsedStep === undefined) {
    return 'Focus next step did not match the required kind.'
  }
  const nextStep: ProjectFocusNextStepType | null =
    parsedStep?.kind === 'resume'
      ? snapshot.resumeChatId === undefined
        ? null
        : { ...parsedStep, kind: 'resume', chatId: snapshot.resumeChatId }
      : parsedStep === null
        ? null
        : { ...parsedStep, kind: parsedStep.kind as Exclude<FocusNextStepKind, 'resume'> }
  if (parsedStep?.kind === 'resume' && nextStep === null) {
    return 'Focus resume target is unavailable.'
  }
  const claims = filterProjectClaims(parsed.value.claims, snapshot.attempts)
  return transactProjectFocus(db, () => {
    const project = loadProject(db, projectId)
    if (project === undefined || snapshot.projectId !== projectId) return 'unknown project'
    if (project.goal !== snapshot.goal) return 'Project goal changed during Focus refresh.'
    persistProjectFocusRecap({ db, projectId, goal: snapshot.goal, claims, nextStep, attribution })
    // The interpretation and next step can depend on evidence even if it wasn't cited.
    if (!reuse.replaceFocusDependencies(projectId, [...snapshot.attempts.keys()])) {
      return 'Focus evidence changed during refresh.'
    }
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

function inspectAttemptForProject(
  db: DatabaseSync,
  reuse: ReuseStore,
  projectId: string,
  attemptId: string,
): FocusAttemptInspect | undefined {
  const project = loadProject(db, projectId)
  const chatId = attemptChatId(db, attemptId)
  if (project === undefined || chatId === undefined) return
  const originProjectId = loadChat(db, chatId)?.project_id
  if (originProjectId === projectId) return projectAttempt(db, attemptId)
  if (originProjectId === undefined || originProjectId === null) return

  const interpretation = readCurrentProjectInterpretation(db, reuse, projectId, project.goal)
  const cited = interpretation?.claims.some(
    (claim) =>
      claim.attemptIds.includes(attemptId) &&
      claim.reuseOrigins?.some(
        (origin) => origin.attemptId === attemptId && origin.projectId === originProjectId,
      ),
  )
  if (cited) return projectAttempt(db, attemptId)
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

function readProjectDiscussion(
  db: DatabaseSync,
  reuse: ReuseStore,
  projectId: string,
  reference: DiscussionReference,
) {
  const project = loadProject(db, projectId)
  if (project === undefined) return
  const interpretation = readCurrentProjectInterpretation(db, reuse, projectId, project.goal)
  if (interpretation === undefined) return
  const { claims } = interpretation
  const index = claims.findIndex(
    (entry) =>
      entry.text === reference.claimText && sameAttemptIds(entry.attemptIds, reference.attemptIds),
  )
  const claim = claims[index]
  if (claim !== undefined) return { ...interpretation, goal: project.goal, index, claim }
}

function resolveDiscussionForProject(
  db: DatabaseSync,
  reuse: ReuseStore,
  projectId: string,
  reference: DiscussionReference,
): ProjectDiscussion | undefined {
  const current = readProjectDiscussion(db, reuse, projectId, reference)
  if (current === undefined) return
  const attempts: FocusAttemptInspect[] = []
  for (const id of current.claim.attemptIds) {
    const attempt = projectAttempt(db, id)
    if (attempt === undefined) return
    attempts.push(attempt)
  }
  const reuseDependencies: ProjectDiscussion['reuseDependencies'] = []
  for (const id of current.dependencyIds) {
    if (current.ownAttempts.has(id)) continue
    const attempt = reuse.projectForReuse(projectId, id)
    if (attempt === undefined) return
    const { attemptId, originProjectId, originProject } = attempt
    reuseDependencies.push({ attemptId, originProjectId, originProject })
  }
  return { claim: current.claim, attempts, reuseDependencies }
}

/**
 * Challenge revision replaces the attached claim and withdraws the next step.
 *
 * @param {object} input - revise args
 * @returns {string | undefined} error or undefined on success
 */
function reviseFocusFromChallenge(input: {
  db: DatabaseSync
  chatId: string
  reference: DiscussionReference
  rawJson: string
  attribution: FocusAttribution
}): string | undefined {
  const { db, chatId, reference, rawJson, attribution } = input
  const chat = loadChat(db, chatId)
  if (chat === undefined || !isStandalone(chat)) {
    return 'Focus is only available for Standalone chats.'
  }
  const parsed = parseModelReplyJson(rawJson)
  if (!parsed.ok) {
    return parsed.error
  }
  const recap = readFocus(db, chatId)
  const current = resolveDiscussionForChat(db, chatId, reference)
  if (recap === undefined || current === undefined) return 'This Focus claim is no longer current.'
  const allowed = new Set(current.claim.attemptIds)
  if (
    parsed.value.claims.some((claim) => {
      if (
        typeof claim !== 'object' ||
        claim === null ||
        !('attemptIds' in claim) ||
        !Array.isArray(claim.attemptIds)
      )
        return true
      return claim.attemptIds.some((id: unknown) => typeof id !== 'string' || !allowed.has(id))
    })
  )
    return 'Focus revision must cite the discussed evidence.'
  const replacements = filterClaims(parsed.value.claims, allowed)
  if (replacements.length !== parsed.value.claims.length)
    return 'Focus revision must cite the discussed evidence.'
  const claims = [...recap.focus.claims]
  const index = claims.findIndex(
    (claim) =>
      claim.text === reference.claimText && sameAttemptIds(claim.attemptIds, reference.attemptIds),
  )
  claims.splice(index, 1, ...replacements)
  persistFocusRecap({
    db,
    chatId,
    claims,
    nextStep: JSON_NULL,
    attribution,
  })
}

function reviseProjectFocusFromChallenge(input: {
  db: DatabaseSync
  reuse: ReuseStore
  projectId: string
  reference: DiscussionReference
  rawJson: string
  attribution: FocusAttribution
}): string | undefined {
  const { db, reuse, projectId, reference, rawJson, attribution } = input
  const parsed = parseProjectModelReplyJson(rawJson)
  if (!parsed.ok) return parsed.error

  return transactProjectFocus(db, () => {
    const current = readProjectDiscussion(db, reuse, projectId, reference)
    if (current === undefined) return 'This Project Focus claim is no longer current.'

    const attempts = new Map<string, ProjectAttemptEvidence>()
    for (const id of current.claim.attemptIds) {
      if (current.ownAttempts.has(id)) {
        const attempt = projectAttempt(db, id)
        if (attempt === undefined) return 'This Project Focus attempt is no longer available.'
        attempts.set(id, { work: attempt.classification })
      } else {
        const attempt = reuse.projectForReuse(projectId, id)
        if (attempt === undefined) return 'This Project Focus attempt is no longer available.'
        attempts.set(id, reusedAttemptEvidence(attempt))
      }
    }
    const replacements = filterProjectClaims(parsed.value.claims, attempts)
    if (replacements.length !== parsed.value.claims.length) {
      return 'Project Focus revision must cite the discussed evidence.'
    }
    current.claims.splice(current.index, 1, ...replacements)
    persistProjectFocusRecap({
      db,
      projectId,
      goal: current.goal,
      claims: current.claims,
      nextStep: JSON_NULL,
      attribution,
    })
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
  const reuse = createReuseStore(db)
  return {
    read: (chatId) => readFocus(db, chatId),
    modelInput: (chatId) => modelInputForChat(db, chatId),
    saveModelOutput: (chatId, rawJson, attribution) =>
      saveFocusModelOutput({ db, chatId, rawJson, attribution }),
    readProject: (projectId) => readProjectFocus(db, reuse, projectId),
    modelInputProject: (projectId, reuseAttempts) =>
      modelInputForProject(db, projectId, reuseAttempts),
    saveProjectModelOutput: (projectId, rawJson, attribution, snapshot) =>
      saveProjectFocusModelOutput({ db, reuse, projectId, rawJson, attribution, snapshot }),
    clearProject: (projectId) => clearProjectFocus(db, projectId),
    inspectAttempt: (chatId, attemptId) => inspectAttemptForChat(db, chatId, attemptId),
    inspectProjectAttempt: (projectId, attemptId) =>
      inspectAttemptForProject(db, reuse, projectId, attemptId),
    resolveDiscussion: (chatId, reference) => resolveDiscussionForChat(db, chatId, reference),
    resolveProjectDiscussion: (projectId, reference) =>
      resolveDiscussionForProject(db, reuse, projectId, reference),
    reviseFromChallenge: (chatId, reference, rawJson, attribution) =>
      reviseFocusFromChallenge({ db, chatId, reference, rawJson, attribution }),
    reviseProjectFromChallenge: (projectId, reference, rawJson, attribution) =>
      reviseProjectFocusFromChallenge({ db, reuse, projectId, reference, rawJson, attribution }),
  }
}

export { createFocusStore, migrateFocus, migrateProjectFocus }
export type { FocusAttribution, FocusStore }
