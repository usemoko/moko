/**
 * Sidecar-owned learning store (spec #85): standalone chats and their
 * attributed messages on a private `node:sqlite` database, separate from the
 * credential store.
 *
 * Path resolution mirrors agent-auth: `MOKO_LEARNING_STORE_PATH` (or an
 * explicit argument) overrides the platform app-data default `learning.db`.
 * `:memory:` is supported for tests. Schema versioning uses SQLite
 * `user_version` with a transactional migration ladder from version 1.
 */

import { randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { ChatDetail, ChatDonePayload, ChatMessage, ChatSummary } from '@moko/agent-contract'

/** Environment variable overriding the learning store database path. */
const LEARNING_STORE_PATH_ENV = 'MOKO_LEARNING_STORE_PATH'

/** Supported schema version written via PRAGMA user_version. */
const LEARNING_SCHEMA_VERSION = 1

/** Max code-point length for list titles (full text lives only in messages). */
const TITLE_MAX_LENGTH = 72

/** In-memory SQLite path used by tests. */
const MEMORY_PATH = ':memory:'

/**
 * The learning store database path: env override, else the platform default.
 *
 * @returns {string} the resolved database file path (or `:memory:`).
 */
function learningStorePath(): string {
  const override = process.env[LEARNING_STORE_PATH_ENV]
  if (override !== undefined && override.trim().length > 0) {
    return override
  }
  return defaultLearningStorePath()
}

/**
 * The platform app-data default: `~/Library/Application Support` on macOS,
 * `%LOCALAPPDATA%` on Windows, `$XDG_DATA_HOME` elsewhere — same layout as the
 * credential store, distinct `learning.db` file.
 *
 * @returns {string} the default database file path.
 */
function defaultLearningStorePath(): string {
  switch (process.platform) {
    case 'darwin': {
      return join(homedir(), 'Library', 'Application Support', 'moko', 'learning.db')
    }
    case 'win32': {
      return join(
        process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
        'moko',
        'learning.db',
      )
    }
    default: {
      return join(
        process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'),
        'moko',
        'learning.db',
      )
    }
  }
}

/**
 * Migration ladder: index `n` migrates from version `n` to `n + 1`.
 * Version 0 → 1 creates chats + cascading messages.
 */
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
]

/**
 * Applies every pending migration under one BEGIN IMMEDIATE so concurrent
 * openers cannot both observe version 0 and double-apply the ladder. Bumps
 * `PRAGMA user_version` inside that transaction. Throws when the on-disk
 * version is newer than this build supports.
 *
 * @param {DatabaseSync} db - the open learning store database.
 * @returns {void}
 */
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

/**
 * Opens (creating if needed) the learning store database and runs migrations.
 * File paths get owner-only (0600) permissions best-effort; `:memory:` skips
 * filesystem setup. Closes the handle if setup fails after open.
 *
 * @param {string} dbPath - the database file path or `:memory:`.
 * @returns {DatabaseSync} the open, migrated database handle.
 */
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
        // Best-effort owner-only permissions (e.g. ignored on Windows).
      }
    }
    // busy_timeout before the first lock-taking pragma (credential-store order).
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

/**
 * Bounded single-line list title from the first user prompt. Full text is
 * stored only on the message row. Cap is by Unicode code points so a
 * trailing surrogate pair is never split.
 *
 * @param {string} text - the first successful user turn text.
 * @returns {string} collapsed, length-capped title.
 */
function chatTitleFromFirstPrompt(text: string): string {
  const singleLine = text.replace(/\s+/g, ' ').trim()
  // UTF-16 length is an upper bound on code-point count.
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
}

interface MessageRow {
  role: 'user' | 'assistant'
  text: string
  created_at: number
  provider: string | null
  account: string | null
  model: string | null
}

/**
 * Maps a chat row to the shared {@link ChatSummary} wire shape.
 *
 * @param {ChatRow} row - the database chat row.
 * @returns {ChatSummary} the summary.
 */
function toChatSummary(row: ChatRow): ChatSummary {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
  }
}

/**
 * Maps a message row to the shared discriminated {@link ChatMessage}.
 *
 * @param {MessageRow} row - the database message row.
 * @returns {ChatMessage} the wire message.
 */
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

/**
 * Durable standalone-chat store owned by the sidecar.
 */
interface LearningStore {
  /** Closes the underlying database handle. */
  close(): void
  /** Summaries of every chat, newest first. */
  listChats(): ChatSummary[]
  /** Creates an empty chat and returns its summary. */
  createChat(): ChatSummary
  /** Whether this chat still exists, without reading its transcript. */
  hasChat(chatId: string): boolean
  /**
   * Full chat plus ordered messages, or `undefined` when missing.
   *
   * @param {string} chatId - the chat UUID.
   */
  readChat(chatId: string): ChatDetail | undefined
  /**
   * Deletes a chat and cascades its messages.
   *
   * @param {string} chatId - the chat UUID.
   * @returns {boolean} true when a row was deleted.
   */
  deleteChat(chatId: string): boolean
  /**
   * Atomically appends the user text and assistant reply. Sets the chat
   * title from the first user prompt. Returns false when the chat was
   * deleted before persistence (no phantom rows).
   *
   * @param {string} chatId - the chat UUID.
   * @param {string} text - the learner's turn text.
   * @param {ChatDonePayload} reply - the completed assistant reply + attribution.
   * @returns {boolean} true when both messages were committed.
   */
  commitTurn(chatId: string, text: string, reply: ChatDonePayload): boolean
}

/**
 * SQLite-backed {@link LearningStore} on `node:sqlite`.
 */
class SqliteLearningStore implements LearningStore {
  readonly #db: DatabaseSync

  /**
   * @param {DatabaseSync} db - the open database handle.
   */
  private constructor(db: DatabaseSync) {
    this.#db = db
  }

  /**
   * Opens (creating if needed) the learning store at the resolved path and
   * runs the migration ladder.
   *
   * @param {string} [dbPath] - explicit path (defaults to env or app-data).
   * @returns {SqliteLearningStore} the open store.
   */
  static open(dbPath: string = learningStorePath()): SqliteLearningStore {
    return new SqliteLearningStore(prepareLearningDatabase(dbPath))
  }

  close(): void {
    this.#db.close()
  }

  listChats(): ChatSummary[] {
    const rows = this.#db
      .prepare('SELECT id, title, created_at FROM chats ORDER BY created_at DESC, id DESC')
      .all() as unknown as ChatRow[]
    return rows.map(toChatSummary)
  }

  createChat(): ChatSummary {
    const id = randomUUID()
    const createdAt = Date.now()
    this.#db
      .prepare('INSERT INTO chats (id, title, created_at) VALUES (?, ?, ?)')
      .run(id, '', createdAt)
    return { id, title: '', createdAt }
  }

  hasChat(chatId: string): boolean {
    return this.#db.prepare('SELECT 1 FROM chats WHERE id = ?').get(chatId) !== undefined
  }

  readChat(chatId: string): ChatDetail | undefined {
    const chat = this.#db
      .prepare('SELECT id, title, created_at FROM chats WHERE id = ?')
      .get(chatId) as ChatRow | undefined
    if (chat === undefined) {
      return undefined
    }
    const rows = this.#db
      .prepare(
        'SELECT role, text, created_at, provider, account, model FROM messages WHERE chat_id = ? ORDER BY id ASC',
      )
      .all(chatId) as unknown as MessageRow[]
    return {
      chat: toChatSummary(chat),
      messages: rows.map(toChatMessage),
    }
  }

  deleteChat(chatId: string): boolean {
    const result = this.#db.prepare('DELETE FROM chats WHERE id = ?').run(chatId)
    return result.changes > 0
  }

  commitTurn(chatId: string, text: string, reply: ChatDonePayload): boolean {
    return this.#transaction(() => {
      const chat = this.#db.prepare('SELECT title FROM chats WHERE id = ?').get(chatId) as
        | Pick<ChatRow, 'title'>
        | undefined
      if (chat === undefined) {
        return false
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
      return true
    })
  }

  /**
   * Runs `fn` inside a BEGIN IMMEDIATE/COMMIT transaction, rolling back on
   * error.
   *
   * @param {() => T} fn - the work to run transactionally.
   * @returns {T} the work result.
   */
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

/**
 * Opens the SQLite learning store (spec #85). Path comes from the explicit
 * argument, else `MOKO_LEARNING_STORE_PATH`, else the platform app-data
 * `learning.db`. File databases are created with owner-only (0600)
 * permissions; pass `:memory:` for an ephemeral store.
 *
 * @param {string} [path] - explicit path override (tests, local mode).
 * @returns {LearningStore} the open store.
 */
function createLearningStore(path?: string): LearningStore {
  return SqliteLearningStore.open(path)
}

export { createLearningStore, type LearningStore }
