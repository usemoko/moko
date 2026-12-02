/**
 * Explicit JSON null for Focus wire fields (`nextStep`, `generatedAt`) and SQL NULL.
 */
// oxlint-disable-next-line unicorn/no-null -- Focus wire + SQL NULL use JSON/SQL null
const JSON_NULL = null

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = /^```(?:json)?\s*(?<body>[\s\S]*?)\s*```$/iu.exec(trimmed)
  return fenced?.groups?.body?.trim() ?? trimmed
}

function isSqlNull(value: unknown): value is null {
  return value === JSON_NULL
}

function isStandaloneChat(row: { project_id: string | null }): boolean {
  return isSqlNull(row.project_id)
}

export { isSqlNull, isStandaloneChat, JSON_NULL, stripJsonFence }
