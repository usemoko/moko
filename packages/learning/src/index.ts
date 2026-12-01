/**
 * Sidecar-owned learning store (#85–#87, #92): Projects, Standalone chats,
 * messages, practice, teaching checks on private `node:sqlite`, separate from
 * credentials. Path: `MOKO_LEARNING_STORE_PATH` or app-data `learning.db`.
 * Schema via `user_version` (v1 chats/messages → v2 projects/practice/teaching).
 */

import { randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type {
  ChatDetail,
  ChatDonePayload,
  ChatMessage,
  ChatSummary,
  PracticeAction,
  PracticeProblem,
  Project,
  ProjectPlan,
} from '@moko/agent-contract'

const LEARNING_STORE_PATH_ENV = 'MOKO_LEARNING_STORE_PATH'
const LEARNING_SCHEMA_VERSION = 2
const TITLE_MAX_LENGTH = 72
const MEMORY_PATH = ':memory:'

/** Turn-side learning tool outcomes. */
type LearningEffect =
  | { kind: 'check'; question: string }
  | { kind: 'skip' }
  | { kind: 'answered-check' }
  | { kind: 'problem'; id: string; statement: string; solution: string }
  | { kind: 'feedback'; attemptId: string; text: string }

/** Teaching counters on ChatDetail.learning when meaningful (derived). */
interface ChatLearningState {
  pendingCheck: boolean
  skippedChecks: number
}

/** Structured problem/feedback effect rejected — roll back the whole turn. */
class StructuredEffectRejected extends Error {
  constructor() {
    super('structured learning effect rejected')
    this.name = 'StructuredEffectRejected'
  }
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
]

// Hold one write lock for the whole migration ladder: concurrent openers
// cannot both read the same user_version and try to apply a migration.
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
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function prepareLearningDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== MEMORY_PATH) {
    mkdirSync(dirname(dbPath), { recursive: true })
  }
  const db = new DatabaseSync(dbPath)
  try {
    if (dbPath !== MEMORY_PATH) {
      try {
        chmodSync(dbPath, 0o600)
      } catch {
        // Best-effort owner-only (e.g. Windows).
      }
    }
    // Wait rather than fail on the first lock-taking pragma.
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
}

interface MessageRow {
  role: 'user' | 'assistant'
  text: string
  created_at: number
  provider: string | null
  account: string | null
  model: string | null
}

interface ProjectRow {
  id: string
  title: string
  goal: string
  path: string
  next_step: string | null
  created_at: number
}

interface PracticeJoinRow {
  id: string
  chat_id: string
  statement: string
  draft: string
  status: PracticeProblem['status']
  solution: string
  attempt_id: string | null
  attempt_response: string | null
  feedback_text: string | null
  feedback_provider: string | null
  feedback_account: string | null
  feedback_model: string | null
}

const PRACTICE_SELECT = `
  SELECT p.id, p.chat_id, p.statement, p.draft, p.status, p.solution,
         a.id AS attempt_id, a.response AS attempt_response,
         a.feedback_text, a.feedback_provider, a.feedback_account, a.feedback_model
  FROM practice_problems p
  LEFT JOIN practice_attempts a ON a.problem_id = p.id`

function toChatSummary(row: ChatRow): ChatSummary {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    ...(row.project_id !== null ? { projectId: row.project_id } : {}),
  } as ChatSummary
}

function toChatMessage(row: MessageRow): ChatMessage {
  if (row.role === 'user') {
    return { role: 'user', text: row.text, createdAt: row.created_at }
  }
  if (row.provider === null || row.account === null || row.model === null) {
    throw new Error('assistant message missing provider/account/model attribution')
  }
  return {
    role: 'assistant',
    text: row.text,
    createdAt: row.created_at,
    provider: row.provider,
    account: row.account,
    model: row.model,
  }
}

function parsePath(raw: string): string[] {
  const value = JSON.parse(raw) as unknown
  if (!Array.isArray(value) || value.some((s) => typeof s !== 'string')) {
    throw new Error('corrupt project path in learning store')
  }
  return value as string[]
}

function toProject(row: ProjectRow, history: { goal: string; changed_at: number }[]): Project {
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    path: parsePath(row.path),
    nextStep: row.next_step,
    createdAt: row.created_at,
    goalHistory: history.map((h) => ({ goal: h.goal, changedAt: h.changed_at })),
  }
}

function toPracticeProblem(row: PracticeJoinRow): PracticeProblem {
  const problem: PracticeProblem = {
    id: row.id,
    chatId: row.chat_id,
    statement: row.statement,
    draft: row.draft,
    status: row.status,
  }
  if (row.status !== 'active' && row.status !== 'left') {
    problem.solution = row.solution
  }
  if (row.attempt_id !== null && row.attempt_response !== null) {
    problem.attempt = {
      id: row.attempt_id,
      response: row.attempt_response,
      classification: 'independent',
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
    }
  }
  return problem
}

interface LearningStore {
  close(): void
  listChats(): ChatSummary[]
  createChat(projectId?: string): ChatSummary
  hasChat(chatId: string): boolean
  readChat(chatId: string): ChatDetail | undefined
  deleteChat(chatId: string): boolean
  /**
   * Atomic messages + effects. Rejected structured effects roll back the turn
   * (false). Teaching check/skip/answered no-op quietly when not applicable.
   */
  commitTurn(
    chatId: string,
    text: string,
    reply: ChatDonePayload,
    effects?: LearningEffect[],
  ): boolean
  listProjects(): Project[]
  readProject(id: string): Project | undefined
  createProject(plan: ProjectPlan): Project
  updateProject(id: string, plan: ProjectPlan): Project | undefined
  deleteProject(id: string): boolean
  /** Latest problem for the chat (any status), by rowid. */
  readPractice(chatId: string): PracticeProblem | null
  readPracticeById(chatId: string, problemId: string): PracticeProblem | null
  practiceAction(chatId: string, problemId: string, action: PracticeAction): PracticeProblem | null
  teachingState(chatId: string): ChatLearningState
}

class SqliteLearningStore implements LearningStore {
  readonly #db: DatabaseSync

  private constructor(db: DatabaseSync) {
    this.#db = db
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
        'SELECT id, title, created_at, project_id FROM chats ORDER BY created_at DESC, id DESC',
      )
      .all() as unknown as ChatRow[]
    return rows.map(toChatSummary)
  }

  createChat(projectId?: string): ChatSummary {
    const id = randomUUID()
    const createdAt = Date.now()
    this.#db
      .prepare('INSERT INTO chats (id, title, created_at, project_id) VALUES (?, ?, ?, ?)')
      .run(id, '', createdAt, projectId ?? null)
    return toChatSummary({
      id,
      title: '',
      created_at: createdAt,
      project_id: projectId ?? null,
    })
  }

  hasChat(chatId: string): boolean {
    return this.#db.prepare('SELECT 1 FROM chats WHERE id = ?').get(chatId) !== undefined
  }

  readChat(chatId: string): ChatDetail | undefined {
    const chat = this.#db
      .prepare('SELECT id, title, created_at, project_id FROM chats WHERE id = ?')
      .get(chatId) as ChatRow | undefined
    if (chat === undefined) return undefined
    const rows = this.#db
      .prepare(
        'SELECT role, text, created_at, provider, account, model FROM messages WHERE chat_id = ? ORDER BY id ASC',
      )
      .all(chatId) as unknown as MessageRow[]
    const learning = this.#teachingStateFor(chatId)
    const detail = {
      chat: toChatSummary(chat),
      messages: rows.map(toChatMessage),
    } as ChatDetail
    if (learning.pendingCheck || learning.skippedChecks > 0) {
      ;(detail as ChatDetail & { learning?: ChatLearningState }).learning = learning
    }
    return detail
  }

  deleteChat(chatId: string): boolean {
    return this.#db.prepare('DELETE FROM chats WHERE id = ?').run(chatId).changes > 0
  }

  commitTurn(
    chatId: string,
    text: string,
    reply: ChatDonePayload,
    effects?: LearningEffect[],
  ): boolean {
    try {
      return this.#transaction(() => {
        const chat = this.#db
          .prepare('SELECT title, project_id FROM chats WHERE id = ?')
          .get(chatId) as Pick<ChatRow, 'title' | 'project_id'> | undefined
        if (chat === undefined) return false

        const list = effects ?? []
        for (const effect of list) {
          if (effect.kind === 'problem' || effect.kind === 'feedback') {
            this.#applyStructured(chatId, chat.project_id, reply, effect)
          }
        }

        if (chat.title === '') {
          this.#db
            .prepare('UPDATE chats SET title = ? WHERE id = ?')
            .run(chatTitleFromFirstPrompt(text), chatId)
        }
        const now = Date.now()
        this.#db
          .prepare(
            'INSERT INTO messages (chat_id, role, text, created_at, provider, account, model) VALUES (?, ?, ?, ?, NULL, NULL, NULL)',
          )
          .run(chatId, 'user', text, now)
        this.#db
          .prepare(
            'INSERT INTO messages (chat_id, role, text, created_at, provider, account, model) VALUES (?, ?, ?, ?, ?, ?, ?)',
          )
          .run(chatId, 'assistant', reply.text, now, reply.provider, reply.account, reply.model)

        for (const effect of list) {
          if (
            effect.kind === 'check' ||
            effect.kind === 'skip' ||
            effect.kind === 'answered-check'
          ) {
            this.#applyTeaching(chatId, effect)
          }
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
        'SELECT id, title, goal, path, next_step, created_at FROM projects ORDER BY created_at DESC, id DESC',
      )
      .all() as unknown as ProjectRow[]
    return rows.map((row) => toProject(row, this.#goalHistory(row.id)))
  }

  readProject(id: string): Project | undefined {
    const row = this.#db
      .prepare('SELECT id, title, goal, path, next_step, created_at FROM projects WHERE id = ?')
      .get(id) as ProjectRow | undefined
    return row === undefined ? undefined : toProject(row, this.#goalHistory(id))
  }

  createProject(plan: ProjectPlan): Project {
    const id = randomUUID()
    const createdAt = Date.now()
    this.#transaction(() => {
      this.#db
        .prepare(
          'INSERT INTO projects (id, title, goal, path, next_step, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(id, plan.title, plan.goal, JSON.stringify(plan.path), plan.nextStep, createdAt)
      this.#db
        .prepare('INSERT INTO project_goal_history (project_id, goal, changed_at) VALUES (?, ?, ?)')
        .run(id, plan.goal, createdAt)
    })
    return this.readProject(id)!
  }

  updateProject(id: string, plan: ProjectPlan): Project | undefined {
    return this.#transaction(() => {
      const existing = this.#db.prepare('SELECT goal FROM projects WHERE id = ?').get(id) as
        | { goal: string }
        | undefined
      if (existing === undefined) return undefined
      this.#db
        .prepare('UPDATE projects SET title = ?, goal = ?, path = ?, next_step = ? WHERE id = ?')
        .run(plan.title, plan.goal, JSON.stringify(plan.path), plan.nextStep, id)
      if (plan.goal !== existing.goal) {
        this.#db
          .prepare(
            'INSERT INTO project_goal_history (project_id, goal, changed_at) VALUES (?, ?, ?)',
          )
          .run(id, plan.goal, Date.now())
      }
      return this.readProject(id)
    })
  }

  deleteProject(id: string): boolean {
    return this.#db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes > 0
  }

  readPractice(chatId: string): PracticeProblem | null {
    const row = this.#db
      .prepare(
        `${PRACTICE_SELECT}
         WHERE p.chat_id = ?
         ORDER BY p.rowid DESC LIMIT 1`,
      )
      .get(chatId) as PracticeJoinRow | undefined
    return row === undefined ? null : toPracticeProblem(row)
  }

  readPracticeById(chatId: string, problemId: string): PracticeProblem | null {
    const row = this.#db
      .prepare(`${PRACTICE_SELECT} WHERE p.chat_id = ? AND p.id = ?`)
      .get(chatId, problemId) as PracticeJoinRow | undefined
    return row === undefined ? null : toPracticeProblem(row)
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
          this.#db
            .prepare(
              `INSERT INTO practice_attempts (id, problem_id, response, classification) VALUES (?, ?, ?, 'independent')`,
            )
            .run(randomUUID(), problemId, action.response)
          this.#db
            .prepare(`UPDATE practice_problems SET status = 'submitted', draft = ? WHERE id = ?`)
            .run(action.response, problemId)
          break
        }
        default:
          return null
      }

      return this.readPracticeById(chatId, problemId)
    })
  }

  teachingState(chatId: string): ChatLearningState {
    if (!this.hasChat(chatId)) return { pendingCheck: false, skippedChecks: 0 }
    return this.#teachingStateFor(chatId)
  }

  #teachingStateFor(chatId: string): ChatLearningState {
    const pending = this.#db
      .prepare(`SELECT 1 FROM teaching_checks WHERE chat_id = ? AND outcome = 'pending' LIMIT 1`)
      .get(chatId)
    const skipped = this.#db
      .prepare(
        `SELECT COUNT(*) AS n FROM teaching_checks WHERE chat_id = ? AND outcome = 'skipped'`,
      )
      .get(chatId) as { n: number | bigint }
    return {
      pendingCheck: pending !== undefined,
      skippedChecks: Number(skipped.n),
    }
  }

  #applyStructured(
    chatId: string,
    projectId: string | null,
    reply: ChatDonePayload,
    effect: Extract<LearningEffect, { kind: 'problem' } | { kind: 'feedback' }>,
  ): void {
    if (effect.kind === 'problem') {
      if (projectId !== null) throw new StructuredEffectRejected()
      if (
        effect.id.trim().length === 0 ||
        effect.statement.trim().length === 0 ||
        effect.solution.trim().length === 0
      ) {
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
      return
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
    const updated = this.#db
      .prepare(
        `UPDATE practice_attempts
         SET feedback_text = ?, feedback_provider = ?, feedback_account = ?, feedback_model = ?
         WHERE id = ? AND feedback_text IS NULL`,
      )
      .run(effect.text, reply.provider, reply.account, reply.model, effect.attemptId)
    if (updated.changes === 0) throw new StructuredEffectRejected()
  }

  #applyTeaching(
    chatId: string,
    effect: Extract<
      LearningEffect,
      { kind: 'check' } | { kind: 'skip' } | { kind: 'answered-check' }
    >,
  ): void {
    switch (effect.kind) {
      case 'check':
        // Authoritative question lives on the effect (reply text may also
        // carry a prior streamed explanation for the assistant bubble).
        this.#db
          .prepare(
            `UPDATE teaching_checks SET outcome = 'answered' WHERE chat_id = ? AND outcome = 'pending'`,
          )
          .run(chatId)
        this.#db
          .prepare(
            `INSERT INTO teaching_checks (chat_id, question, outcome, created_at) VALUES (?, ?, 'pending', ?)`,
          )
          .run(chatId, effect.question, Date.now())
        return
      case 'skip':
        this.#db
          .prepare(
            `UPDATE teaching_checks SET outcome = 'skipped' WHERE chat_id = ? AND outcome = 'pending'`,
          )
          .run(chatId)
        return
      case 'answered-check':
        this.#db
          .prepare(
            `UPDATE teaching_checks SET outcome = 'answered' WHERE chat_id = ? AND outcome = 'pending'`,
          )
          .run(chatId)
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
export type { ChatLearningState, LearningEffect, LearningStore }
