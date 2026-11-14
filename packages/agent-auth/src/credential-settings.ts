/**
 * Active model selection persistence for the SQLite credential store
 * (spec #21). The selection lives in a single `settings` row as JSON.
 */

import type { DatabaseSync } from 'node:sqlite'

import { isPlainRecord, parseJson } from './credential-serde.js'
import type { ActiveSelection } from './types.js'

/** The settings row key holding the persisted active model selection. */
const ACTIVE_SELECTION_SETTINGS_KEY = 'active_selection'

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

/**
 * Reads the persisted active model selection, if one has been set.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @returns {ActiveSelection | undefined} the persisted selection, if set and valid.
 */
function readActiveSelection(db: DatabaseSync): ActiveSelection | undefined {
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(ACTIVE_SELECTION_SETTINGS_KEY) as { value: string } | undefined
  if (row === undefined) {
    return undefined
  }
  return parseActiveSelection(row.value)
}

/**
 * Persists the active model selection.
 *
 * @param {DatabaseSync} db - the credential store database.
 * @param {ActiveSelection} selection - the selection to persist.
 * @returns {void}
 */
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

export { clearActiveSelection, readActiveSelection, writeActiveSelection }
