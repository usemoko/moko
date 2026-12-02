import type { DatabaseSync } from 'node:sqlite'

import type { ActiveSelection } from '../types.js'
import { isPlainRecord, parseJson } from './serde.js'

const ACTIVE_SELECTION_SETTINGS_KEY = 'active_selection'

/** Settings row key: JSON string[] of `provider\\0accountKey` grounding blocks. */
const GROUNDING_BLOCKED_SETTINGS_KEY = 'grounding_blocked_accounts'

/**
 * The persisted active model selection parsed from a settings row value;
 * `undefined` on malformed JSON or a wrong-shaped payload. The row id is
 * the selection's internal persistence handle — public account references
 * use account keys, never this id.
 *
 * @param {string} value - the raw settings row value.
 * @returns {ActiveSelection | undefined} the parsed selection, if valid.
 */
function parseActiveSelection(value: string): ActiveSelection | undefined {
  const parsed: unknown = parseJson(value)
  if (
    isPlainRecord(parsed) &&
    typeof parsed.provider === 'string' &&
    typeof parsed.rowId === 'number' &&
    typeof parsed.model === 'string'
  ) {
    return { provider: parsed.provider, rowId: parsed.rowId, model: parsed.model }
  }
  return undefined
}

function readActiveSelection(db: DatabaseSync): ActiveSelection | undefined {
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(ACTIVE_SELECTION_SETTINGS_KEY) as { value: string } | undefined
  if (row === undefined) {
    return undefined
  }
  return parseActiveSelection(row.value)
}

function writeActiveSelection(db: DatabaseSync, selection: ActiveSelection): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(ACTIVE_SELECTION_SETTINGS_KEY, JSON.stringify(selection))
}

/**
 * Removes the persisted active model selection (signed-out / no usable
 * account left): the gui reads the absence as "no selection".
 *
 * @param {DatabaseSync} db - the credential store database.
 * @returns {void}
 */
function clearActiveSelection(db: DatabaseSync): void {
  db.prepare('DELETE FROM settings WHERE key = ?').run(ACTIVE_SELECTION_SETTINGS_KEY)
}

function groundingBlockKey(provider: string, accountKey: string): string {
  return `${provider}\0${accountKey}`
}

function readGroundingBlocked(db: DatabaseSync): Set<string> {
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(GROUNDING_BLOCKED_SETTINGS_KEY) as { value: string } | undefined
  if (row === undefined) {
    return new Set()
  }
  const parsed: unknown = parseJson(row.value)
  if (!Array.isArray(parsed)) {
    return new Set()
  }
  const keys = new Set<string>()
  for (const entry of parsed) {
    if (typeof entry === 'string' && entry.length > 0) {
      keys.add(entry)
    }
  }
  return keys
}

function writeGroundingBlocked(db: DatabaseSync, keys: ReadonlySet<string>): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(GROUNDING_BLOCKED_SETTINGS_KEY, JSON.stringify([...keys]))
}

/**
 * Marks one account unable to receive Project-source excerpts after a
 * terminal SIWC rejection. Durable across store reopen.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {string} provider - provider id.
 * @param {string} accountKey - public account key.
 * @returns {void}
 */
function markGroundingBlocked(db: DatabaseSync, provider: string, accountKey: string): void {
  const keys = readGroundingBlocked(db)
  keys.add(groundingBlockKey(provider, accountKey))
  writeGroundingBlocked(db, keys)
}

function isGroundingBlocked(db: DatabaseSync, provider: string, accountKey: string): boolean {
  return readGroundingBlocked(db).has(groundingBlockKey(provider, accountKey))
}

export {
  clearActiveSelection,
  isGroundingBlocked,
  markGroundingBlocked,
  readActiveSelection,
  writeActiveSelection,
}
