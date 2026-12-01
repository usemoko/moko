/**
 * JSON helpers for Standalone Focus (#90).
 */

/**
 * Explicit JSON null for Focus wire fields (`nextStep`, `generatedAt`) and SQL NULL.
 */
// oxlint-disable-next-line unicorn/no-null -- Focus wire + SQL NULL use JSON/SQL null
const JSON_NULL = null

/**
 * Strip optional markdown fences around model JSON.
 *
 * @param {string} raw - model reply text
 * @returns {string} inner JSON text when fenced, otherwise trimmed raw
 */
function stripJsonFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = /^```(?:json)?\s*(?<body>[\s\S]*?)\s*```$/iu.exec(trimmed)
  return fenced?.groups?.body?.trim() ?? trimmed
}

/**
 * True when a SQLite/JS value is SQL NULL (runtime null).
 *
 * @param {unknown} value - row field
 * @returns {boolean} whether the value is null
 */
function isSqlNull(value: unknown): value is null {
  return value === JSON_NULL
}

/**
 * Standalone chats have no project_id (SQL NULL).
 *
 * @param {{ project_id: string | null }} row - chat scope row
 * @returns {boolean} true when the chat is Standalone
 */
function isStandaloneChat(row: { project_id: string | null }): boolean {
  return isSqlNull(row.project_id)
}

export { isSqlNull, isStandaloneChat, JSON_NULL, stripJsonFence }
