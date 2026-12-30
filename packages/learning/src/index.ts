import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

import { preparePrivateStorePath } from '@moko/agent-auth/private-store'
import type {
  DirectionPlan,
  AdaptationNote,
  AttemptOutcome,
  ChatDetail,
  ChatDiscussionReference,
  ChatDonePayload,
  MessageAttachment,
  MessageTrace,
  ChatMessage,
  TeachingNote,
  ChatSummary,
  ContinueTarget,
  PracticeAction,
  PracticeHelpEvent,
  PracticeProblem,
  PathDecision,
  MarkAction,
  MarkTargetKind,
  PathGraph,
  PathPickNote,
  PathHistoryEntry,
  PathProgress,
  PathProposal,
  Project,
  ProjectPlan,
} from '@moko/agent-contract'
import type { ProjectIndependence } from '@moko/agent-contract/independence'
import type { PracticeFormat } from '@moko/agent-contract/practice-format'
import type { TeachingDialLevelOf } from '@moko/agent-contract/teaching-dials'

import { createAdaptationStore, migrateAdaptation, policyAdaptation } from './adaptation.js'
import type { AdaptationStore } from './adaptation.js'
import {
  appendFeedbackCorrection,
  loadCorrections,
  migrateFeedbackCorrections,
} from './attempt-projection.js'
import { createChatCardStore, migrateChatCards } from './chat-cards.js'
import type { ChatCardStore } from './chat-cards.js'
import {
  migrateChatSearch,
  searchSiblingChats,
  projectRecapVisible,
  visibleSiblingChat,
  visibleSiblingChats,
} from './chat-reads.js'
import type { SiblingChat, SiblingChats, SiblingHit, SiblingScope } from './chat-reads.js'
import {
  createChatSharingStore,
  migrateChatSharing,
  migrateGlobalChatSharing,
} from './chat-sharing.js'
import type { ChatSharingStore } from './chat-sharing.js'
import {
  createCodeVersions,
  migrateCodeNoteDismissals,
  migrateCodeVersions,
} from './code-versions.js'
import type { CodeVersions } from './code-versions.js'
import { readDiagnostic } from './diagnostic.js'
import type { Diagnostic } from './diagnostic.js'
import { createDirectionPlans, migrateDirectionPlans } from './direction-plans.js'
import type { DirectionPlans, StoredPlan } from './direction-plans.js'
import {
  createExecutionSetupStore,
  isSetupComplete,
  migrateExecutionSetup,
} from './execution-setup.js'
import type { ExecutionSetupStore } from './execution-setup.js'
import { createFocusStore, migrateFocus, migrateProjectFocus } from './focus.js'
import type { FocusStore } from './focus.js'
import { createGroundingStore, migrateGrounding } from './grounding.js'
import type { GroundingStore } from './grounding.js'
import { projectIndependence } from './independence.js'
import {
  createLearnerProfileStore,
  migrateLearnerProfile,
  migrateProfileCategories,
} from './learner-profile.js'
import type { LearnerProfileStore } from './learner-profile.js'
import { createPathDetailing, migratePathDetailing } from './path-detailing.js'
import type { PathDetailing } from './path-detailing.js'
import { assignIds, diffGraphs, removeMilestone } from './path-graph.js'
import { createPathMarks, migratePathMarks } from './path-marks.js'
import type { PathMarks } from './path-marks.js'
import { createPathPicks, migratePathPicks } from './path-picks.js'
import type { PathPicks } from './path-picks.js'
import { projectPathProgress } from './path-progress.js'
import { createPathRevisions, migrateGraphPaths, migratePathRevisions } from './path-revisions.js'
import type { BriefGrounding, PathDraft, PathRevisions, StoredBrief } from './path-revisions.js'
import { createPolicyGenerationRuns, migratePolicyGeneration } from './policy-generation.js'
import type { PolicyGenerationRuns } from './policy-generation.js'
import {
  migratePracticeFormat,
  planFormats,
  readProblemFormat,
  writeProblemFormat,
} from './practice-format.js'
import type { FormatPlan } from './practice-format.js'
import {
  attemptVerdict,
  createPracticeTestStore,
  migratePracticeTests,
  writeProblemTests,
} from './practice-tests.js'
import type { PracticeTestStore, ProblemTests } from './practice-tests.js'
import { createPredictionCheckStore, migratePredictionChecks } from './prediction-checks.js'
import type { PredictionCheckStore, PredictionSnippet } from './prediction-checks.js'
import { createProjectRepoStore, migrateProjectRepo } from './project-repo.js'
import type { ProjectRepoStore } from './project-repo.js'
import {
  createProjectSources,
  migrateProjectSourceImports,
  migrateProjectSources,
} from './project-sources.js'
import type { ProjectSources } from './project-sources.js'
import { createReuseStore, migrateReuse } from './reuse.js'
import type { ReuseAttempt, ReuseStore } from './reuse.js'
import {
  conceptTagsFor,
  isAttemptOutcome,
  migrateScopeState,
  normalizeConceptTag,
  normalizeMisconception,
  problemTags,
  projectScopeState,
  scopeOfChat,
  migratePathTags,
  scopeTags,
  seedPathTags,
  writeProblemTags,
} from './scope-state.js'
import type { ScopeState } from './scope-state.js'
import { createScopeTagEdits } from './scope-tag-edits.js'
import { StatementCachingDatabase } from './statement-cache.js'
import { createTeachingNotes } from './teaching-notes.js'
import type { TeachingNoteProposal, TeachingNotes } from './teaching-notes.js'
import { createTeachingPolicy, migrateTeachingPolicy } from './teaching-policy.js'
import type { TeachingPolicyStore } from './teaching-policy.js'

const LEARNING_STORE_PATH_ENV = 'MOKO_LEARNING_STORE_PATH'
type FormatGuidance = TeachingDialLevelOf<'guidance'>
type ProjectCreator = 'learner' | 'filing'

const LEARNING_SCHEMA_VERSION = 43
const PLANNING_CHAT_TITLE = 'Setting a direction'
const TITLE_MAX_LENGTH = 72
const MEMORY_PATH = ':memory:'

type LearningEffect =
  | { kind: 'check'; question: string; tag?: string; snippet?: PredictionSnippet }
  | { kind: 'skip' }
  | { kind: 'answered-check'; outcome?: 'missed' }
  | {
      kind: 'problem'
      id: string
      statement: string
      solution: string
      solutionPassageIds?: string[]
      tags?: string[]
      tests?: ProblemTests
      format?: PracticeFormat
    }
  | {
      kind: 'feedback'
      attemptId: string
      text: string
      outcome?: AttemptOutcome
      misconception?: string
    }
  | {
      kind: 'correction'
      attemptId: string
      id: string
      text: string
      outcome?: AttemptOutcome
      misconception?: string
    }
  | { kind: 'focus-revise'; claims: unknown[]; nextStep?: unknown }
  | { kind: 'hint-offered'; problemId: string; id: string; text: string }
  | { kind: 'clarification'; problemId: string; text: string }
  | { kind: 'solution-seen'; problemId: string }
  | { kind: 'teaching-note'; note: TeachingNoteProposal }

interface ChatLearningState {
  pendingCheck: boolean
  skippedChecks: number
}

class StructuredEffectRejected extends Error {
  constructor() {
    super('structured learning effect rejected')
    this.name = 'StructuredEffectRejected'
  }
}

function dedupePassageIds(raw: string[] | undefined): string[] {
  if (raw === undefined || raw.length === 0) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of raw) {
    if (typeof value !== 'string') continue
    const id = value.trim()
    if (id.length === 0 || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

function learningStorePath(): string {
  const override = process.env[LEARNING_STORE_PATH_ENV]
  if (override !== undefined && override.trim().length > 0) {
    return override
  }
  return defaultLearningStorePath()
}

function defaultLearningStorePath(): string {
  switch (process.platform) {
    case 'darwin':
      return join(homedir(), 'Library', 'Application Support', 'moko', 'learning.db')
    case 'win32':
      return join(
        process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
        'moko',
        'learning.db',
      )
    default:
      return join(
        process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'),
        'moko',
        'learning.db',
      )
  }
}

const MIGRATIONS: readonly ((db: DatabaseSync) => void)[] = [
  (db) => {
    db.exec(`
      CREATE TABLE chats (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        text TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        provider TEXT,
        account TEXT,
        model TEXT
      );
      CREATE INDEX idx_messages_chat_id ON messages(chat_id, id);
    `)
  },
  (db) => {
    db.exec(`
      CREATE TABLE projects (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        goal TEXT NOT NULL,
        path TEXT NOT NULL,
        next_step TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE project_goal_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        goal TEXT NOT NULL,
        changed_at INTEGER NOT NULL
      );
      CREATE INDEX idx_project_goal_history ON project_goal_history(project_id, id);

      ALTER TABLE chats ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE CASCADE;
      CREATE INDEX idx_chats_project_id ON chats(project_id);

      CREATE TABLE teaching_checks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        question TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('pending', 'skipped', 'answered')),
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_teaching_checks_chat ON teaching_checks(chat_id, id);

      CREATE TABLE practice_problems (
        id TEXT PRIMARY KEY NOT NULL,
        chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        statement TEXT NOT NULL,
        draft TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('active', 'left', 'revealed', 'submitted')),
        solution TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_practice_problems_chat ON practice_problems(chat_id, created_at);

      CREATE TABLE practice_attempts (
        id TEXT PRIMARY KEY NOT NULL,
        problem_id TEXT NOT NULL UNIQUE REFERENCES practice_problems(id) ON DELETE CASCADE,
        response TEXT NOT NULL,
        classification TEXT NOT NULL CHECK (classification = 'independent'),
        feedback_text TEXT,
        feedback_provider TEXT,
        feedback_account TEXT,
        feedback_model TEXT
      );
    `)
  },
  (db) => {
    db.exec(`
      CREATE TABLE practice_attempts_new (
        id TEXT PRIMARY KEY NOT NULL,
        problem_id TEXT NOT NULL UNIQUE,
        response TEXT NOT NULL,
        classification TEXT NOT NULL CHECK (classification IN ('independent', 'assisted')),
        feedback_text TEXT,
        feedback_provider TEXT,
        feedback_account TEXT,
        feedback_model TEXT
      );
      INSERT INTO practice_attempts_new
        SELECT id, problem_id, response, classification,
               feedback_text, feedback_provider, feedback_account, feedback_model
        FROM practice_attempts;
      DROP TABLE practice_attempts;

      CREATE TABLE practice_problems_new (
        id TEXT PRIMARY KEY NOT NULL,
        chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        statement TEXT NOT NULL,
        draft TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('active', 'left', 'skipped', 'revealed', 'submitted')),
        solution TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      INSERT INTO practice_problems_new
        SELECT id, chat_id, statement, draft, status, solution, created_at
        FROM practice_problems;
      DROP TABLE practice_problems;
      ALTER TABLE practice_problems_new RENAME TO practice_problems;
      CREATE INDEX idx_practice_problems_chat ON practice_problems(chat_id, created_at);

      CREATE TABLE practice_attempts (
        id TEXT PRIMARY KEY NOT NULL,
        problem_id TEXT NOT NULL UNIQUE REFERENCES practice_problems(id) ON DELETE CASCADE,
        response TEXT NOT NULL,
        classification TEXT NOT NULL CHECK (classification IN ('independent', 'assisted')),
        feedback_text TEXT,
        feedback_provider TEXT,
        feedback_account TEXT,
        feedback_model TEXT
      );
      INSERT INTO practice_attempts
        SELECT id, problem_id, response, classification,
               feedback_text, feedback_provider, feedback_account, feedback_model
        FROM practice_attempts_new;
      DROP TABLE practice_attempts_new;

      CREATE TABLE practice_help (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        problem_id TEXT NOT NULL REFERENCES practice_problems(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('hint', 'clarification')),
        text TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_practice_help_problem ON practice_help(problem_id, id);

      CREATE TABLE practice_hint_offers (
        problem_id TEXT PRIMARY KEY NOT NULL REFERENCES practice_problems(id) ON DELETE CASCADE,
        id TEXT NOT NULL UNIQUE,
        text TEXT NOT NULL
      );

      ALTER TABLE chats ADD COLUMN practice_skipped INTEGER NOT NULL DEFAULT 0;
    `)
  },
  (db) => {
    migrateProjectSources(db)
  },
  (db) => {
    migrateProjectSourceImports(db)
  },
  (db) => {
    migrateFocus(db)
  },
  (db) => {
    migrateGrounding(db)
  },
  (db) => {
    db.exec('ALTER TABLE messages ADD COLUMN grounding TEXT')
  },
  (db) => {
    db.exec(`
      CREATE TABLE practice_solution_passages (
        problem_id TEXT NOT NULL REFERENCES practice_problems(id) ON DELETE CASCADE,
        passage_id TEXT NOT NULL,
        PRIMARY KEY (problem_id, passage_id)
      );
      CREATE INDEX idx_practice_solution_passages_passage
        ON practice_solution_passages(passage_id);
    `)
  },
  (db) => {
    migrateProjectFocus(db)
  },
  (db) => {
    migrateFeedbackCorrections(db)
  },
  migrateReuse,
  (db) => {
    db.exec('ALTER TABLE messages ADD COLUMN trace TEXT')
  },
  migrateScopeState,
  migrateTeachingPolicy,
  migrateAdaptation,
  migrateLearnerProfile,
  migratePolicyGeneration,
  migrateProfileCategories,
  migrateExecutionSetup,
  migrateProjectRepo,
  migratePracticeTests,
  migratePracticeFormat,
  migratePredictionChecks,
  (db) => {
    db.exec('ALTER TABLE practice_problems ADD COLUMN solution_shown_at INTEGER')
  },
  migrateChatSharing,
  migrateGlobalChatSharing,
  (db) => {
    db.exec('ALTER TABLE messages ADD COLUMN attachments TEXT')
  },
  migratePathRevisions,
  migrateCodeVersions,
  migrateCodeNoteDismissals,
  migrateGraphPaths,
  (db) => {
    db.exec(
      "ALTER TABLE projects ADD COLUMN created_by TEXT NOT NULL DEFAULT 'learner' CHECK (created_by IN ('learner', 'filing'))",
    )
  },
  migratePathMarks,
  migratePathTags,
  (db) => {
    db.exec(`
      ALTER TABLE project_focus_recaps ADD COLUMN graph_snapshot_json TEXT;
      ALTER TABLE project_focus_recaps ADD COLUMN since_last_time TEXT;
    `)
  },
  (db) => {
    db.exec(`
      ALTER TABLE chats ADD COLUMN milestone_id TEXT;
      ALTER TABLE chats ADD COLUMN milestone_set_at INTEGER;
      CREATE INDEX idx_chats_milestone ON chats(project_id, milestone_id);
      ALTER TABLE project_path_proposals ADD COLUMN source_chat_id TEXT;
    `)
  },
  migrateDirectionPlans,
  migratePathDetailing,
  migratePathPicks,
  migrateChatSearch,
  migrateChatCards,
  (db) => {
    db.exec("ALTER TABLE direction_plans ADD COLUMN threads TEXT NOT NULL DEFAULT '[]'")
  },
]

function ensureIndexes(db: DatabaseSync): void {
  db.exec('CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON messages(chat_id, created_at)')
}

function migrateSchema(db: DatabaseSync): void {
  db.exec('BEGIN IMMEDIATE')
  try {
    const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
    let version = row?.user_version ?? 0
    while (version < MIGRATIONS.length) {
      const migration = MIGRATIONS[version]
      if (migration === undefined) {
        break
      }
      migration(db)
      version += 1
      db.exec(`PRAGMA user_version = ${version}`)
    }
    if (version > LEARNING_SCHEMA_VERSION) {
      throw new Error(
        `Learning store schema version ${version} is newer than supported ${LEARNING_SCHEMA_VERSION}`,
      )
    }
    ensureIndexes(db)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function prepareLearningDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== MEMORY_PATH) {
    preparePrivateStorePath(dbPath)
  }
  const db = new StatementCachingDatabase(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    db.exec('PRAGMA foreign_keys = ON')
    if (dbPath !== MEMORY_PATH) {
      db.exec(`
        PRAGMA journal_mode=WAL;
        PRAGMA synchronous=NORMAL;
      `)
    }
    migrateSchema(db)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

function chatTitleFromFirstPrompt(text: string): string {
  const singleLine = text.replace(/\s+/g, ' ').trim()
  if (singleLine.length <= TITLE_MAX_LENGTH) {
    return singleLine
  }
  let end = 0
  for (let n = 0; n < TITLE_MAX_LENGTH && end < singleLine.length; n++) {
    const cp = singleLine.codePointAt(end)!
    end += cp > 0xffff ? 2 : 1
  }
  return end >= singleLine.length ? singleLine : singleLine.slice(0, end)
}

interface ChatRow {
  id: string
  title: string
  created_at: number
  project_id: string | null
  milestone_id: string | null
  milestone_set_at?: number | null
  last_activity_at?: number | null
  thread?: string | null
}

interface MessageRow {
  id: number
  role: 'user' | 'assistant'
  text: string
  created_at: number
  provider: string | null
  account: string | null
  model: string | null
  grounding: string | null
  trace: string | null
  attachments: string | null
}

interface ProjectRow {
  id: string
  title: string
  goal: string
  path: string
  next_step: string | null
  graph: string | null
  created_at: number
  last_activity_at?: number | null
}

interface PracticeJoinRow {
  id: string
  chat_id: string
  statement: string
  draft: string
  status: PracticeProblem['status']
  solution: string
  solution_shown_at: number | null
  attempt_id: string | null
  attempt_response: string | null
  attempt_classification: 'independent' | 'assisted' | null
  feedback_text: string | null
  feedback_provider: string | null
  feedback_account: string | null
  feedback_model: string | null
  attempt_outcome: AttemptOutcome | null
  attempt_misconception: string | null
}

const PRACTICE_SELECT = `
  SELECT p.id, p.chat_id, p.statement, p.draft, p.status, p.solution, p.solution_shown_at,
         a.id AS attempt_id, a.response AS attempt_response,
         a.classification AS attempt_classification,
         a.feedback_text, a.feedback_provider, a.feedback_account, a.feedback_model,
         a.outcome AS attempt_outcome, a.misconception AS attempt_misconception
  FROM practice_problems p
  LEFT JOIN practice_attempts a ON a.problem_id = p.id`

function toChatSummary(row: ChatRow): ChatSummary {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    lastActivityAt: row.last_activity_at ?? row.created_at,
    ...(row.project_id !== null ? { projectId: row.project_id } : {}),
    ...(row.milestone_id !== null ? { milestoneId: row.milestone_id } : {}),
    ...(row.thread == null ? {} : { thread: row.thread }),
  } as ChatSummary
}

function parseMessageGrounding(raw: string | null): ChatDonePayload['grounding'] | undefined {
  if (raw === null || raw === '') {
    return undefined
  }
  return JSON.parse(raw) as ChatDonePayload['grounding']
}

function toChatMessage(
  row: MessageRow,
  notes: Map<number, TeachingNote[]>,
  adaptations: Map<number, AdaptationNote[]>,
): ChatMessage {
  if (row.role === 'user') {
    const attachments =
      row.attachments === null ? [] : (JSON.parse(row.attachments) as MessageAttachment[])
    return {
      role: 'user',
      text: row.text,
      createdAt: row.created_at,
      ...(attachments.length > 0 ? { attachments } : {}),
    }
  }
  if (row.provider === null || row.account === null || row.model === null) {
    throw new Error('assistant message missing provider/account/model attribution')
  }
  const grounding = parseMessageGrounding(row.grounding)
  const trace =
    row.trace === null || row.trace === '' ? undefined : (JSON.parse(row.trace) as MessageTrace)
  return {
    role: 'assistant',
    text: row.text,
    createdAt: row.created_at,
    provider: row.provider,
    account: row.account,
    model: row.model,
    ...(grounding !== undefined ? { grounding } : {}),
    ...(trace !== undefined ? { trace } : {}),
    ...(adaptations.has(row.id) ? { adaptations: adaptations.get(row.id)! } : {}),
    ...(notes.has(row.id) ? { notes: notes.get(row.id)! } : {}),
  }
}

function parsePath(raw: string): string[] {
  const value = JSON.parse(raw) as unknown
  if (!Array.isArray(value) || value.some((s) => typeof s !== 'string')) {
    throw new Error('corrupt project path in learning store')
  }
  return value as string[]
}

function toProject(
  row: ProjectRow,
  history: { goal: string; changed_at: number }[],
  pathProposal: PathProposal | undefined,
  progress?: (graph: PathGraph) => PathProgress,
  continueTarget?: (graph: PathGraph, progress: PathProgress) => ContinueTarget | undefined,
  direction: ProjectDirection = {},
): Project {
  const graph = row.graph === null ? undefined : (JSON.parse(row.graph) as PathGraph)
  const pathProgress = graph !== undefined && progress !== undefined ? progress(graph) : undefined
  const target =
    graph !== undefined && pathProgress !== undefined
      ? continueTarget?.(graph, pathProgress)
      : undefined
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    path: parsePath(row.path),
    nextStep: row.next_step,
    createdAt: row.created_at,
    lastActivityAt: row.last_activity_at ?? row.created_at,
    goalHistory: history.map((h) => ({ goal: h.goal, changedAt: h.changed_at })),
    ...(graph === undefined ? {} : { graph }),
    ...(pathProgress === undefined ? {} : { progress: pathProgress }),
    ...(pathProposal !== undefined ? { pathProposal } : {}),
    ...(target === undefined ? {} : { continueTarget: target }),
    ...(graph === undefined || direction.grounding === undefined
      ? {}
      : { grounding: direction.grounding }),
    ...(graph === undefined || direction.detailing === undefined
      ? {}
      : { detailing: direction.detailing }),
    ...(graph === undefined || direction.detailingError === undefined
      ? {}
      : { detailingError: direction.detailingError }),
    ...(direction.banner === undefined ? {} : { directionBanner: direction.banner }),
    ...(direction.plan === undefined ? {} : { directionPlan: direction.plan }),
  }
}

function publicPlan(plan: StoredPlan, diagnostic: Diagnostic | undefined): DirectionPlan {
  const { projectId: _project, turns: _turns, gist: _gist, ...rest } = plan
  if (plan.stage !== 'diagnostic' || diagnostic === undefined) return rest
  return {
    ...rest,
    diagnostic: {
      items: diagnostic.items.length,
      ...(diagnostic.next === undefined ? {} : { next: diagnostic.next }),
    },
  }
}

interface ProjectDirection {
  grounding?: BriefGrounding
  detailing?: string
  detailingError?: { milestoneId: string; message: string }
  banner?: 'shown' | 'dismissed'
  plan?: DirectionPlan
}

function solutionVisible(row: PracticeJoinRow): boolean {
  if (row.status === 'revealed') return true
  if (row.status !== 'submitted') return false
  return row.feedback_text !== null || row.solution_shown_at !== null
}

function toPracticeProblem(
  row: PracticeJoinRow,
  help: PracticeHelpEvent[],
  hintOfferId: string | null,
): PracticeProblem {
  const problem: PracticeProblem = {
    id: row.id,
    chatId: row.chat_id,
    statement: row.statement,
    draft: row.draft,
    status: row.status,
  }
  if (help.length > 0) {
    problem.help = help
  }
  if (hintOfferId !== null && (row.status === 'active' || row.status === 'left')) {
    problem.hintOffer = { id: hintOfferId }
  }
  if (solutionVisible(row)) {
    problem.solution = row.solution
  }
  if (
    row.attempt_id !== null &&
    row.attempt_response !== null &&
    row.attempt_classification !== null
  ) {
    problem.attempt = {
      id: row.attempt_id,
      response: row.attempt_response,
      classification: row.attempt_classification,
      ...(row.feedback_text !== null &&
      row.feedback_provider !== null &&
      row.feedback_account !== null &&
      row.feedback_model !== null
        ? {
            feedback: {
              text: row.feedback_text,
              provider: row.feedback_provider,
              account: row.feedback_account,
              model: row.feedback_model,
            },
          }
        : {}),
      ...(row.attempt_outcome !== null ? { outcome: row.attempt_outcome } : {}),
      ...(row.attempt_misconception !== null ? { misconception: row.attempt_misconception } : {}),
    }
  }
  return problem
}

interface TurnEvidence {
  reuseAttemptIds?: readonly string[]
  discussion?: ChatDiscussionReference
  trace?: MessageTrace
  attachments?: readonly MessageAttachment[]
}

interface LearningStore {
  readonly sources: ProjectSources
  readonly focus: FocusStore
  readonly grounding: GroundingStore
  readonly chatSharing: ChatSharingStore
  readonly chatCards: ChatCardStore
  readonly reuse: ReuseStore
  readonly profile: LearnerProfileStore
  readonly execution: ExecutionSetupStore
  readonly repo: ProjectRepoStore
  readonly tests: PracticeTestStore
  readonly predictions: PredictionCheckStore
  readonly adaptation: AdaptationStore
  readonly policy: TeachingPolicyStore
  readonly notes: TeachingNotes
  readonly generation: PolicyGenerationRuns
  readonly codeVersions: CodeVersions
  close(): void
  listChats(): ChatSummary[]
  createChat(projectId?: string, milestoneId?: string | null): ChatSummary
  hasChat(chatId: string): boolean
  readChat(chatId: string, options?: { forProvider: true }): ChatDetail | undefined
  deleteChat(chatId: string): boolean
  siblingChats(projectId: string, scope: SiblingScope): SiblingChats
  projectRecapVisible(projectId: string, scope: SiblingScope): boolean
  siblingChat(chatId: string, scope: SiblingScope): SiblingChat | undefined
  searchSiblingChats(
    projectId: string,
    scope: SiblingScope,
    query: string,
    limit: number,
  ): SiblingHit[]
  moveChat(chatId: string, projectId: string | null): ChatSummary | undefined
  setChatThread(chatId: string, thread: string | null): ChatSummary | undefined
  setChatMilestone(
    chatId: string,
    milestoneId: string | null,
  ): ChatSummary | 'unknown-chat' | 'unknown-milestone'
  commitTurn(
    chatId: string,
    text: string,
    reply: ChatDonePayload,
    effects?: LearningEffect[],
    evidence?: TurnEvidence,
  ): boolean
  listProjects(): Project[]
  readProject(id: string): Project | undefined
  createProject(plan: ProjectPlan, includeChatId?: string, createdBy?: ProjectCreator): Project
  createdByFiling(projectId: string): boolean
  updateProject(id: string, plan: ProjectPlan): Project | undefined
  deleteProject(id: string): boolean
  proposePath(projectId: string, draft: PathDraft, sourceChatId?: string): PathProposal
  hasPathProposals(projectId: string): boolean
  decidePathProposal(
    projectId: string,
    proposalId: string,
    decision: PathDecision,
  ): Project | 'stale' | undefined
  removeMilestone(projectId: string, milestoneId: string): Project | undefined
  updateDirection(projectId: string, graph: PathGraph): Project | undefined
  recordPathPick(
    chatId: string,
    projectId: string,
    pick: { milestoneId: string; previous: string },
  ): PathPickNote | undefined
  undoPathPick(
    chatId: string,
    pickId: string,
  ): { pick: PathPickNote; projectId: string } | 'stale' | undefined
  markPath(
    projectId: string,
    targetKind: MarkTargetKind,
    targetId: string,
    action: MarkAction,
  ): Project | 'unknown-target' | 'not-markable' | undefined
  useSimplePath(
    projectId: string,
    steps?: { path?: readonly string[]; nextStep?: string | null },
  ): Project | undefined
  pathHistory(projectId: string): PathHistoryEntry[] | undefined
  recordPathBrief(projectId: string, grounding: BriefGrounding, brief: unknown): string
  pathBrief(projectId: string, briefId?: string): StoredBrief | undefined
  setDetailing(projectId: string, milestoneId: string | undefined): void
  setDetailingError(
    projectId: string,
    error: { milestoneId: string; message: string } | undefined,
  ): void
  readonly plans: DirectionPlans
  startDirectionPlan(projectId: string): ChatSummary | undefined
  planDiagnostic(chatId: string, turns?: number): Diagnostic | undefined
  projectMatchTerms(): Map<string, string[]>
  addProjectMatchTerms(projectId: string, terms: readonly string[]): void
  readPractice(chatId: string): PracticeProblem | null
  practiceSolution(chatId: string, problemId: string): string | undefined
  readPracticeById(chatId: string, problemId: string): PracticeProblem | null
  practiceAction(chatId: string, problemId: string, action: PracticeAction): PracticeProblem | null
  practiceSkipped(chatId: string): boolean
  teachingState(chatId: string): ChatLearningState
  scopeState(chatId: string, reused?: readonly ReuseAttempt[]): ScopeState
  conceptTags(problemIds: readonly string[]): string[]
  formatPlan(chatId: string): FormatPlan
  isSourceBackedPractice(chatId: string, problemId: string): boolean
  withheldSolutionPassageIds(projectId: string): string[]
  independence(projectId: string): ProjectIndependence | undefined
}

class SqliteLearningStore implements LearningStore {
  readonly #db: DatabaseSync
  readonly sources: ProjectSources
  readonly focus: FocusStore
  readonly grounding: GroundingStore
  readonly chatSharing: ChatSharingStore
  readonly chatCards: ChatCardStore
  readonly reuse: ReuseStore
  readonly profile: LearnerProfileStore
  readonly execution: ExecutionSetupStore
  readonly repo: ProjectRepoStore
  readonly tests: PracticeTestStore
  readonly predictions: PredictionCheckStore
  readonly adaptation: AdaptationStore
  readonly policy: TeachingPolicyStore
  readonly notes: TeachingNotes
  readonly generation: PolicyGenerationRuns
  readonly codeVersions: CodeVersions
  readonly #paths: PathRevisions
  readonly #marks: PathMarks
  readonly #detailing: PathDetailing
  readonly #picks: PathPicks
  readonly plans: DirectionPlans

  private constructor(db: DatabaseSync) {
    this.#db = db
    this.sources = createProjectSources(db)
    this.focus = createFocusStore(db)
    this.grounding = createGroundingStore(db)
    this.chatSharing = createChatSharingStore(db)
    this.chatCards = createChatCardStore(db, this)
    this.reuse = createReuseStore(db)
    this.profile = createLearnerProfileStore(db)
    this.execution = createExecutionSetupStore(db)
    this.repo = createProjectRepoStore(db)
    this.#paths = createPathRevisions(db)
    this.#marks = createPathMarks(db)
    this.#detailing = createPathDetailing(db)
    this.#detailing.interruptAll()
    this.#picks = createPathPicks(db)
    this.plans = createDirectionPlans(db)
    this.codeVersions = createCodeVersions(db)
    this.tests = createPracticeTestStore(db)
    this.predictions = createPredictionCheckStore(db)
    const profile = this.profile
    this.policy = createTeachingPolicy(db, {
      tags: createScopeTagEdits(db),
      citationExists: (id) => profile.activeEntries().some((entry) => entry.id === id),
      statedDialLink: (dial) => {
        const link = profile.dialLinks().find((candidate) => candidate.dial === dial)
        return link === undefined ? undefined : { level: link.level, entryId: link.entryId }
      },
    })
    this.notes = createTeachingNotes(db, this.policy, this.profile)
    this.adaptation = createAdaptationStore(db, policyAdaptation(this.policy))
    this.generation = createPolicyGenerationRuns(db, this.policy)
  }

  static open(dbPath: string = learningStorePath()): SqliteLearningStore {
    return new SqliteLearningStore(prepareLearningDatabase(dbPath))
  }

  close(): void {
    this.#db.close()
  }

  listChats(): ChatSummary[] {
    const rows = this.#db
      .prepare(
        `SELECT id, title, created_at, project_id, milestone_id, milestone_set_at, thread,
           COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.chat_id = chats.id), created_at) AS last_activity_at
         FROM chats ORDER BY last_activity_at DESC, created_at DESC, id DESC`,
      )
      .all() as unknown as ChatRow[]
    return rows.map(toChatSummary)
  }

  createChat(projectId?: string, milestoneId?: string | null): ChatSummary {
    const id = randomUUID()
    const createdAt = Date.now()
    const milestone = milestoneId ?? null
    this.#db
      .prepare(
        'INSERT INTO chats (id, title, created_at, project_id, practice_skipped, milestone_id, milestone_set_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
      )
      .run(id, '', createdAt, projectId ?? null, milestone, milestone === null ? null : createdAt)
    if (projectId === undefined) this.policy.current({ kind: 'chat', id })
    return toChatSummary({
      id,
      title: '',
      created_at: createdAt,
      project_id: projectId ?? null,
      milestone_id: milestone,
    })
  }

  hasChat(chatId: string): boolean {
    return this.#db.prepare('SELECT 1 FROM chats WHERE id = ?').get(chatId) !== undefined
  }

  readChat(chatId: string, options?: { forProvider: true }): ChatDetail | undefined {
    const chat = this.#db
      .prepare(
        'SELECT id, title, created_at, project_id, milestone_id, milestone_set_at, thread FROM chats WHERE id = ?',
      )
      .get(chatId) as ChatRow | undefined
    if (chat === undefined) return undefined
    const rows = this.#db
      .prepare(
        `SELECT id, role, text, created_at, provider, account, model, grounding, trace, attachments FROM messages
         WHERE chat_id = ? ${options?.forProvider ? 'AND reused_evidence = 0' : ''} ORDER BY id ASC`,
      )
      .all(chatId) as unknown as MessageRow[]
    const learning = this.#teachingStateFor(chatId)
    const adaptations = options?.forProvider
      ? new Map<number, AdaptationNote[]>()
      : this.adaptation.forChat(chatId)
    const notes = options?.forProvider
      ? new Map<number, TeachingNote[]>()
      : this.notes.forChat(chatId)
    const detail = {
      chat: toChatSummary(chat),
      messages: rows.map((row) => toChatMessage(row, notes, adaptations)),
    } as ChatDetail
    const picks = options?.forProvider ? new Map() : this.#picks.forChat(chatId)
    rows.forEach((row, index) => {
      const message = detail.messages[index]
      const forRow = picks.get(row.id)
      if (message?.role === 'assistant' && forRow !== undefined) message.pathPicks = forRow
    })
    const cue = options?.forProvider ? undefined : this.generation.cueFor(chatId)
    if (cue !== undefined) {
      const index = rows.findIndex((row) => row.id === cue.messageId)
      const message = detail.messages[index]
      if (message?.role === 'assistant') message.generatedPolicy = { snapshotId: cue.snapshotId }
    }
    if (learning.pendingCheck || learning.skippedChecks > 0) {
      ;(detail as ChatDetail & { learning?: ChatLearningState }).learning = learning
    }
    return detail
  }

  deleteChat(chatId: string): boolean {
    return this.#db.prepare('DELETE FROM chats WHERE id = ?').run(chatId).changes > 0
  }

  siblingChats(projectId: string, scope: SiblingScope): SiblingChats {
    return visibleSiblingChats(this, projectId, scope)
  }

  projectRecapVisible(projectId: string, scope: SiblingScope): boolean {
    return projectRecapVisible(this, projectId, scope)
  }

  siblingChat(chatId: string, scope: SiblingScope): SiblingChat | undefined {
    return visibleSiblingChat(this, chatId, scope)
  }

  searchSiblingChats(
    projectId: string,
    scope: SiblingScope,
    query: string,
    limit: number,
  ): SiblingHit[] {
    return searchSiblingChats(this.#db, this, projectId, scope, query, limit)
  }

  moveChat(chatId: string, projectId: string | null): ChatSummary | undefined {
    const moved = this.#transaction(() => {
      if (this.#db.prepare('SELECT 1 FROM chats WHERE id = ?').get(chatId) === undefined) {
        return false
      }
      if (
        projectId !== null &&
        this.#db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) === undefined
      ) {
        return false
      }
      this.#rescopeChat(chatId, projectId)
      return true
    })
    if (!moved) return undefined
    return this.listChats().find((chat) => chat.id === chatId)
  }

  setChatThread(chatId: string, thread: string | null): ChatSummary | undefined {
    const chat = this.#db.prepare('SELECT project_id FROM chats WHERE id = ?').get(chatId) as
      | { project_id: string | null }
      | undefined
    if (chat?.project_id == null) return undefined
    this.chatCards.setThread(chatId, thread === null ? null : thread.trim())
    return this.listChats().find((item) => item.id === chatId)
  }

  setChatMilestone(
    chatId: string,
    milestoneId: string | null,
  ): ChatSummary | 'unknown-chat' | 'unknown-milestone' {
    const chat = this.#db.prepare('SELECT project_id FROM chats WHERE id = ?').get(chatId) as
      | { project_id: string | null }
      | undefined
    if (chat === undefined) return 'unknown-chat'
    if (milestoneId !== null) {
      if (chat.project_id === null) return 'unknown-milestone'
      const project = this.readProject(chat.project_id)
      if (!project?.graph?.milestones.some((item) => item.id === milestoneId)) {
        return 'unknown-milestone'
      }
    }
    this.#db
      .prepare('UPDATE chats SET milestone_id = ?, milestone_set_at = ? WHERE id = ?')
      .run(milestoneId, milestoneId === null ? null : Date.now(), chatId)
    return this.listChats().find((item) => item.id === chatId)!
  }

  #rescopeChat(chatId: string, projectId: string | null): void {
    const current = this.#db.prepare('SELECT project_id FROM chats WHERE id = ?').get(chatId) as
      | { project_id: string | null }
      | undefined
    if (current?.project_id !== projectId) {
      this.#db
        .prepare(
          'UPDATE chats SET project_id = ?, milestone_id = NULL, milestone_set_at = NULL, thread = NULL WHERE id = ?',
        )
        .run(projectId, chatId)
    } else {
      this.#db.prepare('UPDATE chats SET project_id = ? WHERE id = ?').run(projectId, chatId)
    }
    this.#db
      .prepare('UPDATE teaching_checks SET scope_key = ? WHERE chat_id = ?')
      .run(projectId ?? chatId, chatId)
    this.#db
      .prepare('UPDATE adaptations SET scope_kind = ?, scope_id = ? WHERE chat_id = ?')
      .run(projectId === null ? 'chat' : 'project', projectId ?? chatId, chatId)
    if (projectId === null) this.policy.current({ kind: 'chat', id: chatId })
  }

  commitTurn(
    chatId: string,
    text: string,
    reply: ChatDonePayload,
    effects?: LearningEffect[],
    evidence?: TurnEvidence,
  ): boolean {
    try {
      return this.#transaction(() => {
        const chat = this.#db
          .prepare('SELECT title, project_id FROM chats WHERE id = ?')
          .get(chatId) as Pick<ChatRow, 'title' | 'project_id'> | undefined
        if (chat === undefined) return false
        const reuseAttemptIds = evidence?.reuseAttemptIds ?? []
        if (reuseAttemptIds.length > 0) {
          const attempt = this.#db.prepare('SELECT 1 FROM practice_attempts WHERE id = ?')
          if (!reuseAttemptIds.every((id) => attempt.get(id) !== undefined)) return false
        }
        const discussion = evidence?.discussion
        const projectDiscussion = discussion?.scope === 'project-focus' ? discussion : undefined
        if (
          (discussion?.scope === 'focus' &&
            this.focus.resolveDiscussion(chatId, discussion) === undefined) ||
          (projectDiscussion !== undefined &&
            (chat.project_id === null ||
              this.focus.resolveProjectDiscussion(chat.project_id, projectDiscussion) ===
                undefined))
        ) {
          return false
        }

        const list = effects ?? []
        for (const effect of list) {
          if (
            effect.kind === 'problem' ||
            effect.kind === 'feedback' ||
            effect.kind === 'correction' ||
            effect.kind === 'focus-revise' ||
            effect.kind === 'hint-offered' ||
            effect.kind === 'clarification' ||
            effect.kind === 'solution-seen'
          ) {
            this.#applyStructured(chatId, chat.project_id, reply, effect, discussion)
          }
        }

        if (chat.title === '') {
          this.#db
            .prepare('UPDATE chats SET title = ? WHERE id = ?')
            .run(
              chatTitleFromFirstPrompt(text.trim() || (evidence?.attachments?.[0]?.name ?? '')),
              chatId,
            )
        }
        const now = Date.now()
        const userMessageId = Number(
          this.#db
            .prepare(
              'INSERT INTO messages (chat_id, role, text, created_at, provider, account, model, grounding, attachments) VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, ?)',
            )
            .run(
              chatId,
              'user',
              text,
              now,
              evidence?.attachments?.length ? JSON.stringify(evidence.attachments) : null,
            ).lastInsertRowid,
        )
        for (const attachment of evidence?.attachments ?? []) {
          if (attachment.kind === 'code') {
            this.codeVersions.record(chatId, userMessageId, attachment)
          }
        }
        const groundingJson = reply.grounding === undefined ? null : JSON.stringify(reply.grounding)
        const assistant = this.#db
          .prepare(
            `INSERT INTO messages
               (chat_id, role, text, created_at, provider, account, model, grounding, reused_evidence, trace)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            chatId,
            'assistant',
            reply.text,
            now,
            reply.provider,
            reply.account,
            reply.model,
            groundingJson,
            reuseAttemptIds.length > 0 ? 1 : 0,
            evidence?.trace === undefined ? null : JSON.stringify(evidence.trace),
          )
        const assistantMessageId = Number(assistant.lastInsertRowid)

        const note = list.find((effect) => effect.kind === 'teaching-note')
        if (note !== undefined) {
          this.notes.record(chatId, assistantMessageId, text, note.note, {
            userMessageId,
            visibleAttemptIds: evidence?.trace?.attemptIds ?? [],
            renderedEntryIds: evidence?.trace?.profileEntryIds ?? [],
          })
        }

        const missed = list.some(
          (effect) => effect.kind === 'answered-check' && effect.outcome === 'missed',
        )
        for (const effect of list) {
          if (effect.kind === 'answered-check' && missed && effect.outcome !== 'missed') continue
          if (
            effect.kind === 'check' ||
            effect.kind === 'skip' ||
            effect.kind === 'answered-check'
          ) {
            this.#applyTeaching(chatId, effect)
          }
        }

        this.adaptation.announce(chatId, Number(assistant.lastInsertRowid))
        for (const effect of list) {
          if (effect.kind === 'feedback') this.adaptation.afterFeedback(chatId, effect.attemptId)
          if (effect.kind === 'correction')
            this.adaptation.afterCorrection(chatId, effect.attemptId)
        }
        return true
      })
    } catch (error) {
      if (error instanceof StructuredEffectRejected) return false
      throw error
    }
  }

  listProjects(): Project[] {
    const rows = this.#db
      .prepare(
        `SELECT id, title, goal, path, next_step, graph, created_at,
           COALESCE(
           (SELECT MAX(m.created_at) FROM messages m JOIN chats c ON c.id = m.chat_id
            WHERE c.project_id = projects.id),
           created_at) AS last_activity_at
         FROM projects ORDER BY last_activity_at DESC, created_at DESC, id DESC`,
      )
      .all() as unknown as ProjectRow[]
    const histories = Map.groupBy(
      this.#db
        .prepare('SELECT project_id, goal, changed_at FROM project_goal_history ORDER BY id ASC')
        .all() as unknown as { project_id: string; goal: string; changed_at: number }[],
      (entry) => entry.project_id,
    )
    const proposals = this.#paths.pendingByProject()
    return rows.map((row) =>
      toProject(
        row,
        histories.get(row.id) ?? [],
        proposals.get(row.id),
        (graph) => this.#progress(row.id, graph),
        (graph, progress) => this.#continueTarget(row.id, graph, progress),
        this.#direction(row.id),
      ),
    )
  }

  projectMatchTerms(): Map<string, string[]> {
    const rows = this.#db
      .prepare("SELECT id, match_terms FROM projects WHERE match_terms != ''")
      .all() as unknown as { id: string; match_terms: string }[]
    return new Map(rows.map((row) => [row.id, row.match_terms.split('\n')]))
  }

  addProjectMatchTerms(projectId: string, terms: readonly string[]): void {
    const row = this.#db.prepare('SELECT match_terms FROM projects WHERE id = ?').get(projectId) as
      | { match_terms: string }
      | undefined
    if (row === undefined) return
    const existing = row.match_terms === '' ? [] : row.match_terms.split('\n')
    const merged = [...new Set([...existing, ...terms.map((term) => term.trim().toLowerCase())])]
      .filter((term) => term !== '')
      .slice(-60)
    this.#db
      .prepare('UPDATE projects SET match_terms = ? WHERE id = ?')
      .run(merged.join('\n'), projectId)
  }

  readProject(id: string): Project | undefined {
    const row = this.#db
      .prepare(
        `SELECT id, title, goal, path, next_step, graph, created_at,
           COALESCE(
           (SELECT MAX(m.created_at) FROM messages m JOIN chats c ON c.id = m.chat_id
            WHERE c.project_id = projects.id),
           created_at) AS last_activity_at
         FROM projects WHERE id = ?`,
      )
      .get(id) as ProjectRow | undefined
    return row === undefined
      ? undefined
      : toProject(
          row,
          this.#goalHistory(id),
          this.#paths.pending(id),
          (graph) => this.#progress(id, graph),
          (graph, progress) => this.#continueTarget(id, graph, progress),
          this.#direction(id),
        )
  }

  createProject(
    plan: ProjectPlan,
    includeChatId?: string,
    createdBy: ProjectCreator = 'learner',
  ): Project {
    const id = randomUUID()
    const createdAt = Date.now()
    this.#transaction(() => {
      this.#db
        .prepare(
          'INSERT INTO projects (id, title, goal, path, next_step, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(
          id,
          plan.title,
          plan.goal,
          JSON.stringify(plan.path),
          plan.nextStep,
          createdAt,
          createdBy,
        )
      this.#db
        .prepare('INSERT INTO project_goal_history (project_id, goal, changed_at) VALUES (?, ?, ?)')
        .run(id, plan.goal, createdAt)
      if (plan.path.length > 0) {
        this.#paths.record(
          id,
          { shape: 'steps', path: plan.path, nextStep: plan.nextStep },
          'learner',
        )
      }
      this.policy.current({ kind: 'project', id })
      if (includeChatId !== undefined) {
        const chat = this.#db
          .prepare('SELECT id, project_id FROM chats WHERE id = ?')
          .get(includeChatId) as { id: string; project_id: string | null } | undefined
        if (chat === undefined) {
          throw new Error(`unknown chat: ${includeChatId}`)
        }
        if (chat.project_id !== null) {
          throw new Error(`chat already belongs to a project: ${includeChatId}`)
        }
        this.#rescopeChat(includeChatId, id)
      }
    })
    return this.readProject(id)!
  }

  updateProject(id: string, plan: ProjectPlan): Project | undefined {
    return this.#transaction(() => {
      const existing = this.#db
        .prepare('SELECT goal, path, next_step, graph FROM projects WHERE id = ?')
        .get(id) as
        | { goal: string; path: string; next_step: string | null; graph: string | null }
        | undefined
      if (existing === undefined) return undefined
      const steps =
        existing.graph === null
          ? { path: JSON.stringify(plan.path), nextStep: plan.nextStep }
          : { path: existing.path, nextStep: existing.next_step }
      if (existing.path !== steps.path || existing.next_step !== steps.nextStep) {
        this.#paths.record(
          id,
          { shape: 'steps', path: plan.path, nextStep: plan.nextStep },
          'learner',
        )
        this.#paths.supersede(id)
      }
      this.#db
        .prepare('UPDATE projects SET title = ?, goal = ?, path = ?, next_step = ? WHERE id = ?')
        .run(plan.title, plan.goal, steps.path, steps.nextStep, id)
      if (plan.goal !== existing.goal) {
        this.#db
          .prepare(
            'INSERT INTO project_goal_history (project_id, goal, changed_at) VALUES (?, ?, ?)',
          )
          .run(id, plan.goal, Date.now())
        this.focus.clearProject(id)
      }
      return this.readProject(id)
    })
  }

  deleteProject(id: string): boolean {
    return this.#db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes > 0
  }

  proposePath(projectId: string, draft: PathDraft, sourceChatId?: string): PathProposal {
    const proposal = this.#transaction(() => {
      if (!('graph' in draft)) return this.#paths.propose(projectId, draft, sourceChatId)
      const project = this.readProject(projectId)
      const waiting = project?.pathProposal
      const current =
        project?.graph ?? (waiting !== undefined && 'graph' in waiting ? waiting.graph : undefined)
      const graph = assignIds(draft.graph, current)
      const base =
        project?.graph !== undefined ||
        graph.milestones.some((m) => current?.milestones.some((old) => old.id === m.id))
          ? current
          : undefined
      return this.#paths.propose(
        projectId,
        {
          graph,
          changes: diffGraphs(base, graph),
          reason: draft.reason,
          ...(draft.briefId === undefined ? {} : { briefId: draft.briefId }),
        },
        sourceChatId,
      )
    })
    if (proposal === undefined) throw new Error(`unknown project: ${projectId}`)
    return proposal
  }

  createdByFiling(projectId: string): boolean {
    const row = this.#db.prepare('SELECT created_by FROM projects WHERE id = ?').get(projectId) as
      | { created_by: string }
      | undefined
    return row?.created_by === 'filing'
  }

  hasPathProposals(projectId: string): boolean {
    return this.#paths.everProposed(projectId)
  }

  decidePathProposal(
    projectId: string,
    proposalId: string,
    decision: PathDecision,
  ): Project | 'stale' | undefined {
    return this.#transaction(() => {
      if (this.readProject(projectId) === undefined) return undefined
      const proposal = this.#paths.pending(projectId)
      if (proposal === undefined || proposal.id !== proposalId) return 'stale'
      this.#paths.settle(projectId, proposalId, decision === 'accept' ? 'accepted' : 'dismissed')
      if (decision === 'accept' && 'graph' in proposal) {
        this.#keepFlatPathInHistory(projectId)
        this.#db
          .prepare("UPDATE projects SET path = '[]', next_step = NULL, graph = ? WHERE id = ?")
          .run(JSON.stringify(proposal.graph), projectId)
        seedPathTags(
          this.#db,
          projectId,
          proposal.graph.milestones.flatMap((m) => m.conceptTags),
        )
        this.#paths.record(
          projectId,
          { shape: 'graph', graph: proposal.graph },
          'tutor',
          proposal.briefId,
        )
      } else if (decision === 'accept' && 'path' in proposal) {
        this.#db
          .prepare('UPDATE projects SET path = ?, next_step = ?, graph = NULL WHERE id = ?')
          .run(JSON.stringify(proposal.path), proposal.nextStep, projectId)
        this.#paths.record(
          projectId,
          { shape: 'steps', path: proposal.path, nextStep: proposal.nextStep },
          'tutor',
        )
      }
      return this.readProject(projectId)
    })
  }

  #progress(projectId: string, graph: PathGraph): PathProgress {
    return projectPathProgress(this.#db, projectId, graph)
  }

  #continueTarget(projectId: string, graph: PathGraph, progress: PathProgress): ContinueTarget {
    if (progress.nextStepId !== undefined) {
      const chat = this.#db
        .prepare(
          `SELECT c.id FROM chats c
           WHERE c.project_id = ? AND trim(c.title) != '${PLANNING_CHAT_TITLE}'
           ORDER BY COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.chat_id = c.id), c.created_at) DESC,
                    c.created_at DESC, c.id DESC
           LIMIT 1`,
        )
        .get(projectId) as { id: string } | undefined
      return {
        kind: 'step',
        milestoneId: graph.suggestedNext,
        stepId: progress.nextStepId,
        ...(chat === undefined ? {} : { chatId: chat.id }),
      }
    }
    const chat = this.#db
      .prepare(
        `SELECT c.id FROM chats c
         WHERE c.project_id = ? AND c.milestone_id = ?
         ORDER BY COALESCE(c.milestone_set_at, c.created_at) DESC,
                  COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.chat_id = c.id), c.created_at) DESC,
                  c.created_at DESC, c.id DESC
         LIMIT 1`,
      )
      .get(projectId, graph.suggestedNext) as { id: string } | undefined
    return {
      kind: 'chat',
      milestoneId: graph.suggestedNext,
      ...(chat === undefined ? {} : { chatId: chat.id }),
    }
  }

  markPath(
    projectId: string,
    targetKind: MarkTargetKind,
    targetId: string,
    action: MarkAction,
  ): Project | 'unknown-target' | 'not-markable' | undefined {
    return this.#transaction(() => {
      const project = this.readProject(projectId)
      if (project === undefined) return undefined
      const milestones = project.graph?.milestones ?? []
      if (targetKind === 'milestone') {
        if (!milestones.some((m) => m.id === targetId)) return 'unknown-target'
      } else {
        const step = milestones.flatMap((m) => m.steps ?? []).find((s) => s.id === targetId)
        if (step === undefined) return 'unknown-target'
        if (step.kind !== 'read' && step.kind !== 'design') return 'not-markable'
      }
      this.#marks.record(projectId, targetKind, targetId, action)
      return this.readProject(projectId)
    })
  }

  #keepFlatPathInHistory(projectId: string): void {
    const project = this.readProject(projectId)
    if (project === undefined || project.graph !== undefined) return
    if (project.path.length === 0 && project.nextStep === null) return
    const last = this.#paths.lastSteps(projectId)
    if (
      last !== undefined &&
      JSON.stringify(last.path) === JSON.stringify(project.path) &&
      last.nextStep === project.nextStep
    ) {
      return
    }
    this.#paths.record(
      projectId,
      { shape: 'steps', path: project.path, nextStep: project.nextStep },
      'learner',
    )
  }

  removeMilestone(projectId: string, milestoneId: string): Project | undefined {
    return this.#transaction(() => {
      const graph = this.readProject(projectId)?.graph
      if (graph === undefined) return undefined
      const next = removeMilestone(graph, milestoneId)
      this.#db
        .prepare('UPDATE projects SET graph = ? WHERE id = ?')
        .run(JSON.stringify(next), projectId)
      this.#paths.record(projectId, { shape: 'graph', graph: next }, 'learner')
      this.#paths.supersede(projectId)
      return this.readProject(projectId)
    })
  }

  recordPathPick(
    chatId: string,
    projectId: string,
    pick: { milestoneId: string; previous: string },
  ): PathPickNote | undefined {
    const outcome = this.readProject(projectId)?.graph?.milestones.find(
      (m) => m.id === pick.milestoneId,
    )?.outcome
    if (outcome === undefined || pick.milestoneId === pick.previous) return undefined
    return this.#picks.record(chatId, projectId, { ...pick, outcome })
  }

  undoPathPick(
    chatId: string,
    pickId: string,
  ): { pick: PathPickNote; projectId: string } | 'stale' | undefined {
    return this.#transaction(() => {
      const stored = this.#picks.read(chatId, pickId)
      if (stored === undefined) return undefined
      if (stored.note.undone) return { pick: stored.note, projectId: stored.projectId }
      const graph = this.readProject(stored.projectId)?.graph
      if (
        graph?.suggestedNext !== stored.note.milestoneId ||
        !graph.milestones.some((m) => m.id === stored.previous)
      ) {
        return 'stale'
      }
      this.#setDirection(stored.projectId, { ...graph, suggestedNext: stored.previous })
      this.#picks.markUndone(pickId)
      return { pick: { ...stored.note, undone: true }, projectId: stored.projectId }
    })
  }

  updateDirection(projectId: string, graph: PathGraph): Project | undefined {
    return this.#transaction(() => this.#setDirection(projectId, graph))
  }

  #setDirection(projectId: string, graph: PathGraph): Project | undefined {
    if (this.readProject(projectId)?.graph === undefined) return undefined
    this.#db
      .prepare('UPDATE projects SET graph = ? WHERE id = ?')
      .run(JSON.stringify(graph), projectId)
    this.#paths.record(projectId, { shape: 'graph', graph }, 'learner')
    this.#paths.supersede(projectId)
    return this.readProject(projectId)
  }

  useSimplePath(
    projectId: string,
    steps: { path?: readonly string[]; nextStep?: string | null } = {},
  ): Project | undefined {
    return this.#transaction(() => {
      const project = this.readProject(projectId)
      if (project === undefined) return undefined
      const last = this.#paths.lastSteps(projectId)
      const path = steps.path ?? last?.path ?? []
      const nextStep = steps.nextStep !== undefined ? steps.nextStep : (last?.nextStep ?? null)
      this.#db
        .prepare('UPDATE projects SET path = ?, next_step = ?, graph = NULL WHERE id = ?')
        .run(JSON.stringify(path), nextStep, projectId)
      this.#paths.record(projectId, { shape: 'steps', path, nextStep }, 'learner')
      this.#paths.supersede(projectId)
      return this.readProject(projectId)
    })
  }

  pathHistory(projectId: string): PathHistoryEntry[] | undefined {
    if (this.readProject(projectId) === undefined) return undefined
    return this.#paths.history(projectId)
  }

  recordPathBrief(projectId: string, grounding: BriefGrounding, brief: unknown): string {
    return this.#paths.recordBrief(projectId, grounding, brief)
  }

  pathBrief(projectId: string, briefId?: string): StoredBrief | undefined {
    return briefId === undefined
      ? this.#paths.latestBrief(projectId)
      : this.#paths.briefById(projectId, briefId)
  }

  setDetailing(projectId: string, milestoneId: string | undefined): void {
    this.#detailing.setDetailing(projectId, milestoneId)
  }

  setDetailingError(
    projectId: string,
    error: { milestoneId: string; message: string } | undefined,
  ): void {
    this.#detailing.setError(projectId, error)
  }

  startDirectionPlan(projectId: string): ChatSummary | undefined {
    return this.#transaction(() => {
      if (this.readProject(projectId) === undefined) return undefined
      const open = this.plans.latest(projectId)
      if (open !== undefined && open.stage !== 'proposed' && open.stage !== 'ended') {
        const chat = this.listChats().find((item) => item.id === open.chatId)
        if (chat !== undefined) return chat
      }
      const chat = this.createChat(projectId)
      this.#db.prepare('UPDATE chats SET title = ? WHERE id = ?').run(PLANNING_CHAT_TITLE, chat.id)
      this.plans.insert(chat.id, projectId)
      return { ...chat, title: PLANNING_CHAT_TITLE }
    })
  }

  #publicPlan(plan: StoredPlan): DirectionPlan {
    return publicPlan(
      plan,
      plan.stage === 'diagnostic' ? this.planDiagnostic(plan.chatId) : undefined,
    )
  }

  planDiagnostic(chatId: string, turns?: number): Diagnostic | undefined {
    const plan = this.plans.forChat(chatId)
    if (plan === undefined) return undefined
    const threads = (plan.threads ?? []).filter((thread) => !thread.new)
    return readDiagnostic(this.#db, chatId, {
      probes: isSetupComplete(this.execution.read()),
      turns: turns ?? plan.turns,
      threads: (threads.length > 0 ? threads : (plan.threads ?? [])).map((thread) => thread.name),
    })
  }

  #direction(projectId: string): ProjectDirection {
    const grounding = this.#paths.latestBrief(projectId)?.grounding
    const { detailing, error: detailingError } = this.#detailing.read(projectId)
    const plan = this.plans.latest(projectId)
    return {
      ...(grounding === undefined ? {} : { grounding }),
      ...(detailing === undefined ? {} : { detailing }),
      ...(detailingError === undefined ? {} : { detailingError }),
      banner: this.plans.bannerDismissed(projectId) ? 'dismissed' : 'shown',
      ...(plan === undefined ? {} : { plan: this.#publicPlan(plan) }),
    }
  }

  practiceSolution(chatId: string, problemId: string): string | undefined {
    const row = this.#db
      .prepare('SELECT solution FROM practice_problems WHERE chat_id = ? AND id = ?')
      .get(chatId, problemId) as { solution: string } | undefined
    return row?.solution
  }

  readPractice(chatId: string): PracticeProblem | null {
    const row = this.#db
      .prepare(
        `${PRACTICE_SELECT}
         WHERE p.chat_id = ?
         ORDER BY p.rowid DESC LIMIT 1`,
      )
      .get(chatId) as PracticeJoinRow | undefined
    return row === undefined ? null : this.#toPractice(row)
  }

  readPracticeById(chatId: string, problemId: string): PracticeProblem | null {
    const row = this.#db
      .prepare(`${PRACTICE_SELECT} WHERE p.chat_id = ? AND p.id = ?`)
      .get(chatId, problemId) as PracticeJoinRow | undefined
    return row === undefined ? null : this.#toPractice(row)
  }

  practiceAction(
    chatId: string,
    problemId: string,
    action: PracticeAction,
  ): PracticeProblem | null {
    return this.#transaction(() => {
      const row = this.#db
        .prepare(`SELECT id, status FROM practice_problems WHERE chat_id = ? AND id = ?`)
        .get(chatId, problemId) as { id: string; status: PracticeProblem['status'] } | undefined
      if (row === undefined) return null

      switch (action.action) {
        case 'leave':
          if (row.status !== 'active') return null
          this.#db
            .prepare(`UPDATE practice_problems SET status = 'left', draft = ? WHERE id = ?`)
            .run(action.draft, problemId)
          break
        case 'resume':
          if (row.status !== 'left') return null
          this.#db
            .prepare(`UPDATE practice_problems SET status = 'active' WHERE id = ?`)
            .run(problemId)
          break
        case 'reveal':
          if (row.status === 'submitted') {
            this.#db
              .prepare(
                `UPDATE practice_problems SET solution_shown_at = coalesce(solution_shown_at, ?)
                 WHERE id = ?`,
              )
              .run(Date.now(), problemId)
            break
          }
          if (row.status !== 'active') return null
          this.#db
            .prepare(`UPDATE practice_problems SET status = 'revealed' WHERE id = ?`)
            .run(problemId)
          break
        case 'submit': {
          if (row.status !== 'active') return null
          if (typeof action.response !== 'string' || action.response.trim().length === 0) {
            return null
          }
          const assisted =
            this.#db
              .prepare(`SELECT 1 FROM practice_help WHERE problem_id = ? AND kind = 'hint' LIMIT 1`)
              .get(problemId) !== undefined
          const classification = assisted ? 'assisted' : 'independent'
          this.#db
            .prepare(
              `INSERT INTO practice_attempts (id, problem_id, response, classification) VALUES (?, ?, ?, ?)`,
            )
            .run(randomUUID(), problemId, action.response, classification)
          this.#db
            .prepare(`UPDATE practice_problems SET status = 'submitted', draft = ? WHERE id = ?`)
            .run(action.response, problemId)
          break
        }
        case 'save-draft':
          if (row.status !== 'active' && row.status !== 'left') return null
          this.#db
            .prepare(`UPDATE practice_problems SET draft = ? WHERE id = ?`)
            .run(action.draft, problemId)
          break
        case 'accept-hint': {
          if (row.status !== 'active' && row.status !== 'left') return null
          const offer = this.#db
            .prepare(`SELECT id, text FROM practice_hint_offers WHERE problem_id = ?`)
            .get(problemId) as { id: string; text: string } | undefined
          if (offer === undefined || offer.id !== action.hintId) return null
          this.#db
            .prepare(
              `INSERT INTO practice_help (problem_id, kind, text, created_at) VALUES (?, 'hint', ?, ?)`,
            )
            .run(problemId, offer.text, Date.now())
          this.#db.prepare(`DELETE FROM practice_hint_offers WHERE problem_id = ?`).run(problemId)
          break
        }
        case 'decline-hint': {
          if (row.status !== 'active' && row.status !== 'left') return null
          const offer = this.#db
            .prepare(`SELECT id FROM practice_hint_offers WHERE problem_id = ?`)
            .get(problemId) as { id: string } | undefined
          if (offer === undefined || offer.id !== action.hintId) return null
          this.#db.prepare(`DELETE FROM practice_hint_offers WHERE problem_id = ?`).run(problemId)
          break
        }
        case 'solution-seen':
          if (row.status !== 'active' && row.status !== 'left') return null
          this.#db
            .prepare(`UPDATE practice_problems SET status = 'revealed' WHERE id = ?`)
            .run(problemId)
          break
        case 'skip':
          if (row.status !== 'active' && row.status !== 'left') return null
          this.#db
            .prepare(`UPDATE practice_problems SET status = 'skipped' WHERE id = ?`)
            .run(problemId)
          this.#db.prepare(`UPDATE chats SET practice_skipped = 1 WHERE id = ?`).run(chatId)
          break
        default:
          return null
      }

      return this.readPracticeById(chatId, problemId)
    })
  }

  practiceSkipped(chatId: string): boolean {
    const row = this.#db.prepare(`SELECT practice_skipped FROM chats WHERE id = ?`).get(chatId) as
      | { practice_skipped: number }
      | undefined
    return row !== undefined && row.practice_skipped !== 0
  }

  teachingState(chatId: string): ChatLearningState {
    if (!this.hasChat(chatId)) return { pendingCheck: false, skippedChecks: 0 }
    return this.#teachingStateFor(chatId)
  }

  scopeState(chatId: string, reused: readonly ReuseAttempt[] = []): ScopeState {
    const scope = scopeOfChat(this.#db, chatId)
    if (scope === undefined) return { tags: [], byTag: [], priorKnowledge: [], untagged: [] }
    return projectScopeState(this.#db, scope, reused)
  }

  conceptTags(problemIds: readonly string[]): string[] {
    return conceptTagsFor(this.#db, problemIds)
  }

  formatPlan(chatId: string): FormatPlan {
    const scope = scopeOfChat(this.#db, chatId) ?? { kind: 'chat' as const, id: chatId }
    return planFormats(
      this.#db,
      scope,
      (tag) => this.policy.resolve(scope, 'guidance', tag).level as FormatGuidance,
    )
  }

  isSourceBackedPractice(chatId: string, problemId: string): boolean {
    return (
      this.#db
        .prepare(
          `SELECT 1 FROM practice_solution_passages sp
       JOIN practice_problems p ON p.id = sp.problem_id
       WHERE p.chat_id = ? AND p.id = ? LIMIT 1`,
        )
        .get(chatId, problemId) !== undefined
    )
  }

  independence(projectId: string): ProjectIndependence | undefined {
    if (this.readProject(projectId) === undefined) return undefined
    return projectIndependence(this.#db, projectId)
  }

  withheldSolutionPassageIds(projectId: string): string[] {
    const rows = this.#db
      .prepare(
        `SELECT DISTINCT sp.passage_id AS passage_id
         FROM practice_solution_passages sp
         INNER JOIN practice_problems p ON p.id = sp.problem_id
         INNER JOIN chats c ON c.id = p.chat_id
         WHERE c.project_id = ? AND p.status IN ('active', 'left')
         ORDER BY sp.passage_id ASC`,
      )
      .all(projectId) as { passage_id: string }[]
    return rows.map((row) => row.passage_id)
  }

  #toPractice(row: PracticeJoinRow): PracticeProblem {
    const helpRows = this.#db
      .prepare(
        `SELECT kind, text, created_at FROM practice_help WHERE problem_id = ? ORDER BY id ASC`,
      )
      .all(row.id) as { kind: 'hint' | 'clarification'; text: string; created_at: number }[]
    const help: PracticeHelpEvent[] = helpRows.map((h) => ({
      kind: h.kind,
      text: h.text,
      createdAt: h.created_at,
    }))
    const offer = this.#db
      .prepare(`SELECT id FROM practice_hint_offers WHERE problem_id = ?`)
      .get(row.id) as { id: string } | undefined
    const problem = toPracticeProblem(row, help, offer?.id ?? null)
    const tags = problemTags(this.#db, row.id)
    if (tags.length > 0) {
      problem.tags = tags
    }
    if (problem.attempt !== undefined) {
      const corrections = loadCorrections(this.#db, problem.attempt.id)
      if (corrections.length > 0) {
        problem.attempt.corrections = corrections
      }
    }
    const tests = this.tests.view(row.id, problem.attempt?.id)
    if (tests !== undefined) {
      problem.tests = tests
    }
    const format = readProblemFormat(this.#db, row.id)
    if (format !== undefined) {
      problem.format = format
    }
    return problem
  }

  #scopeKey(chatId: string): string {
    return scopeOfChat(this.#db, chatId)?.id ?? chatId
  }

  #teachingStateFor(chatId: string): ChatLearningState {
    const scopeKey = this.#scopeKey(chatId)
    const pending = this.#db
      .prepare(`SELECT 1 FROM teaching_checks WHERE scope_key = ? AND outcome = 'pending' LIMIT 1`)
      .get(scopeKey)
    const skipped = this.#db
      .prepare(
        `SELECT COUNT(*) AS n FROM teaching_checks WHERE scope_key = ? AND outcome = 'skipped'`,
      )
      .get(scopeKey) as { n: number | bigint }
    return {
      pendingCheck: pending !== undefined,
      skippedChecks: Number(skipped.n),
    }
  }

  #applyStructured(
    chatId: string,
    projectId: string | null,
    reply: ChatDonePayload,
    effect: Extract<
      LearningEffect,
      | { kind: 'problem' }
      | { kind: 'feedback' }
      | { kind: 'correction' }
      | { kind: 'focus-revise' }
      | { kind: 'hint-offered' }
      | { kind: 'clarification' }
      | { kind: 'solution-seen' }
    >,
    discussion?: ChatDiscussionReference,
  ): void {
    if (effect.kind === 'problem') {
      if (
        effect.id.trim().length === 0 ||
        effect.statement.trim().length === 0 ||
        effect.solution.trim().length === 0
      ) {
        throw new StructuredEffectRejected()
      }
      const passageIds = dedupePassageIds(effect.solutionPassageIds)
      if (passageIds.length > 0 && projectId === null) {
        throw new StructuredEffectRejected()
      }
      if (projectId !== null && !this.#passagesBelongToProject(projectId, passageIds)) {
        throw new StructuredEffectRejected()
      }
      const open = this.#db
        .prepare(
          `SELECT 1 FROM practice_problems WHERE chat_id = ? AND status IN ('active', 'left') LIMIT 1`,
        )
        .get(chatId)
      if (open !== undefined) throw new StructuredEffectRejected()
      const existing = this.#db
        .prepare('SELECT 1 FROM practice_problems WHERE id = ?')
        .get(effect.id)
      if (existing !== undefined) throw new StructuredEffectRejected()
      this.#db
        .prepare(
          `INSERT INTO practice_problems (id, chat_id, statement, draft, status, solution, created_at)
           VALUES (?, ?, ?, '', 'active', ?, ?)`,
        )
        .run(effect.id, chatId, effect.statement, effect.solution, Date.now())
      if (passageIds.length > 0) {
        const insert = this.#db.prepare(
          `INSERT INTO practice_solution_passages (problem_id, passage_id) VALUES (?, ?)`,
        )
        for (const passageId of passageIds) {
          insert.run(effect.id, passageId)
        }
      }
      writeProblemTags(
        this.#db,
        projectId === null ? { kind: 'chat', id: chatId } : { kind: 'project', id: projectId },
        effect.id,
        effect.tags ?? [],
      )
      if (effect.tests !== undefined) writeProblemTests(this.#db, effect.id, effect.tests)
      if (effect.format !== undefined) writeProblemFormat(this.#db, effect.id, effect.format)
      this.#db.prepare(`UPDATE chats SET practice_skipped = 0 WHERE id = ?`).run(chatId)
      return
    }

    if (effect.kind === 'hint-offered') {
      if (typeof effect.text !== 'string' || effect.text.trim().length === 0) {
        throw new StructuredEffectRejected()
      }
      if (effect.id.trim().length === 0 || effect.problemId.trim().length === 0) {
        throw new StructuredEffectRejected()
      }
      const problem = this.#db
        .prepare(`SELECT status FROM practice_problems WHERE chat_id = ? AND id = ?`)
        .get(chatId, effect.problemId) as { status: PracticeProblem['status'] } | undefined
      if (problem === undefined || (problem.status !== 'active' && problem.status !== 'left')) {
        throw new StructuredEffectRejected()
      }
      this.#db
        .prepare(`DELETE FROM practice_hint_offers WHERE problem_id = ?`)
        .run(effect.problemId)
      const idTaken = this.#db
        .prepare(`SELECT 1 FROM practice_hint_offers WHERE id = ?`)
        .get(effect.id)
      if (idTaken !== undefined) throw new StructuredEffectRejected()
      this.#db
        .prepare(`INSERT INTO practice_hint_offers (problem_id, id, text) VALUES (?, ?, ?)`)
        .run(effect.problemId, effect.id, effect.text)
      return
    }

    if (effect.kind === 'clarification') {
      if (typeof effect.text !== 'string' || effect.text.trim().length === 0) {
        throw new StructuredEffectRejected()
      }
      const problem = this.#db
        .prepare(`SELECT status FROM practice_problems WHERE chat_id = ? AND id = ?`)
        .get(chatId, effect.problemId) as { status: PracticeProblem['status'] } | undefined
      if (problem === undefined || (problem.status !== 'active' && problem.status !== 'left')) {
        throw new StructuredEffectRejected()
      }
      this.#db
        .prepare(
          `INSERT INTO practice_help (problem_id, kind, text, created_at) VALUES (?, 'clarification', ?, ?)`,
        )
        .run(effect.problemId, effect.text, Date.now())
      return
    }

    if (effect.kind === 'solution-seen') {
      const problem = this.#db
        .prepare(`SELECT status FROM practice_problems WHERE chat_id = ? AND id = ?`)
        .get(chatId, effect.problemId) as { status: PracticeProblem['status'] } | undefined
      if (problem === undefined || (problem.status !== 'active' && problem.status !== 'left')) {
        throw new StructuredEffectRejected()
      }
      this.#db
        .prepare(`UPDATE practice_problems SET status = 'revealed' WHERE id = ?`)
        .run(effect.problemId)
      return
    }

    if (effect.kind === 'correction') {
      const owned = this.#db
        .prepare(
          `SELECT a.id AS id
           FROM practice_attempts a
           JOIN practice_problems p ON p.id = a.problem_id
           WHERE a.id = ? AND p.chat_id = ?`,
        )
        .get(effect.attemptId, chatId) as { id: string } | undefined
      if (
        owned === undefined &&
        !(discussion?.scope === 'project-focus' && discussion.attemptIds.includes(effect.attemptId))
      ) {
        throw new StructuredEffectRejected()
      }
      const ok = appendFeedbackCorrection({
        db: this.#db,
        attemptId: effect.attemptId,
        id: effect.id,
        text: effect.text,
        provider: reply.provider,
        account: reply.account,
        model: reply.model,
        ...this.#assessment(effect),
      })
      if (!ok) throw new StructuredEffectRejected()
      return
    }

    if (effect.kind === 'focus-revise') {
      const output = JSON.stringify({ claims: effect.claims, nextStep: effect.nextStep ?? null })
      const attribution = { provider: reply.provider, account: reply.account, model: reply.model }
      const error =
        discussion?.scope === 'project-focus' && projectId !== null
          ? this.focus.reviseProjectFromChallenge(projectId, discussion, output, attribution)
          : discussion?.scope === 'focus'
            ? this.focus.reviseFromChallenge(chatId, discussion, output, attribution)
            : 'No Focus claim is attached.'
      if (error !== undefined) throw new StructuredEffectRejected()
      return
    }

    if (effect.kind !== 'feedback') {
      throw new StructuredEffectRejected()
    }
    if (typeof effect.text !== 'string' || effect.text.trim().length === 0) {
      throw new StructuredEffectRejected()
    }
    const attempt = this.#db
      .prepare(
        `SELECT a.feedback_text AS feedback_text
         FROM practice_attempts a
         JOIN practice_problems p ON p.id = a.problem_id
         WHERE a.id = ? AND p.chat_id = ?`,
      )
      .get(effect.attemptId, chatId) as { feedback_text: string | null } | undefined
    if (attempt === undefined || attempt.feedback_text !== null) {
      throw new StructuredEffectRejected()
    }
    const assessment = this.#assessment(effect)
    const verdict = attemptVerdict(this.tests, effect.attemptId, assessment)
    const updated = this.#db
      .prepare(
        `UPDATE practice_attempts
         SET feedback_text = ?, feedback_provider = ?, feedback_account = ?, feedback_model = ?,
             outcome = ?, misconception = ?, model_outcome = ?, test_run_id = ?
         WHERE id = ? AND feedback_text IS NULL`,
      )
      .run(
        effect.text,
        reply.provider,
        reply.account,
        reply.model,
        verdict?.outcome ?? assessment.outcome ?? null,
        assessment.misconception ?? null,
        assessment.outcome ?? null,
        verdict?.testRunId ?? null,
        effect.attemptId,
      )
    if (updated.changes === 0) throw new StructuredEffectRejected()
  }

  #assessment(effect: { outcome?: AttemptOutcome; misconception?: string }): {
    outcome?: AttemptOutcome
    misconception?: string
  } {
    if (effect.outcome !== undefined && !isAttemptOutcome(effect.outcome)) {
      throw new StructuredEffectRejected()
    }
    const misconception = normalizeMisconception(effect.misconception)
    return {
      ...(effect.outcome !== undefined ? { outcome: effect.outcome } : {}),
      ...(misconception !== undefined ? { misconception } : {}),
    }
  }

  #passagesBelongToProject(projectId: string, passageIds: readonly string[]): boolean {
    if (passageIds.length === 0) return true
    const row = this.#db
      .prepare(
        `SELECT COUNT(DISTINCT p.id) AS n
         FROM project_source_passages p
         INNER JOIN project_sources s ON s.id = p.source_id
         WHERE s.project_id = ? AND CAST(p.id AS TEXT) IN (${passageIds.map(() => '?').join(', ')})`,
      )
      .get(projectId, ...passageIds) as { n: number | bigint } | undefined
    return row !== undefined && Number(row.n) === passageIds.length
  }

  #applyTeaching(
    chatId: string,
    effect: Extract<
      LearningEffect,
      { kind: 'check' } | { kind: 'skip' } | { kind: 'answered-check' }
    >,
  ): void {
    const scope = scopeOfChat(this.#db, chatId) ?? { kind: 'chat', id: chatId }
    const settle = this.#db.prepare(
      `UPDATE teaching_checks SET outcome = ? WHERE scope_key = ? AND outcome = 'pending'`,
    )
    switch (effect.kind) {
      case 'check': {
        settle.run('answered', scope.id)
        const tag = normalizeConceptTag(effect.tag)
        const known = tag !== undefined && scopeTags(this.#db, scope).includes(tag)
        const inserted = this.#db
          .prepare(
            `INSERT INTO teaching_checks (chat_id, scope_key, tag, question, outcome, created_at)
             VALUES (?, ?, ?, ?, 'pending', ?)`,
          )
          .run(chatId, scope.id, known ? tag : null, effect.question, Date.now())
        if (effect.snippet !== undefined) {
          this.predictions.attach(Number(inserted.lastInsertRowid), effect.snippet)
        }
        return
      }
      case 'skip':
        settle.run('skipped', scope.id)
        return
      case 'answered-check':
        settle.run(effect.outcome ?? 'answered', scope.id)
        return
    }
  }

  #goalHistory(projectId: string): { goal: string; changed_at: number }[] {
    return this.#db
      .prepare(
        'SELECT goal, changed_at FROM project_goal_history WHERE project_id = ? ORDER BY id ASC',
      )
      .all(projectId) as { goal: string; changed_at: number }[]
  }

  #transaction<T>(fn: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.#db.exec('COMMIT')
      return result
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }
}

function createLearningStore(path?: string): LearningStore {
  return SqliteLearningStore.open(path)
}

export { createLearningStore }
export { migrateFeedbackCorrections, projectAttempt } from './attempt-projection.js'
export type { AttemptProjection } from './attempt-projection.js'
export type { ReuseAttempt } from './reuse.js'
export type {
  ActiveProfileEntry,
  LearnerProfileStore,
  ProfileDialLinkEntry,
  ProfileNoteProposal,
  PromptProfileEntry,
} from './learner-profile.js'
export type { ChatLearningState, LearningEffect, LearningStore, ProjectCreator }
export type { ExecutionSetupStore } from './execution-setup.js'
export type { ProjectRepoStore } from './project-repo.js'
export type { PredictionCheckStore, PredictionSnippet } from './prediction-checks.js'
export type {
  PracticeTestCase,
  PracticeTestStore,
  ProblemTests,
  TestRunEvidence,
} from './practice-tests.js'
export type { AdaptationPolicy, AdaptationStore } from './adaptation.js'
export type { TeachingNoteProposal, TeachingNotes } from './teaching-notes.js'
export type {
  GenerationInputs,
  GenerationProfileEntry,
  GenerationTrigger,
  PolicyGenerationRuns,
  ProposedValue,
} from './policy-generation.js'
export type {
  PolicyBody,
  PolicyScope,
  PolicySnapshot,
  PolicyStamp,
  StatedDialLink,
  TeachingPolicyStore,
  TurnPolicy,
} from './teaching-policy.js'
export type { ChatSharingStore } from './chat-sharing.js'
export type { CardSource, CardToSave, ChatCardStore, StoredChatCard } from './chat-cards.js'
export type { SiblingChat, SiblingChats, SiblingHit, SiblingScope } from './chat-reads.js'
export type { BriefGrounding, PathDraft, StoredBrief } from './path-revisions.js'
export type { DirectionPlans, PlanPatch, StoredPlan } from './direction-plans.js'
export { PLAN_TURN_CAP } from './diagnostic.js'
export type { Diagnostic, DiagnosticItem, DiagnosticResult } from './diagnostic.js'
export { PLANNING_CHAT_TITLE }
export type { GraphDraft } from './path-graph.js'
export { InvalidPathGraph, heavyEdit } from './path-graph.js'
export type { CodeAttachment, CodeNoteDraft, CodeVersions } from './code-versions.js'
