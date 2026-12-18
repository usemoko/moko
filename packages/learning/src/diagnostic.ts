import type { DatabaseSync } from 'node:sqlite'

import type { DiagnosticNext } from '@moko/agent-contract'

const PLAN_TURN_CAP = 10
const MIN_ITEMS = 2
const MAX_ITEMS = 4
const ITEM_TURNS = 2

type DiagnosticResult = 'solved' | 'missed' | 'open'

interface DiagnosticItem {
  kind: 'practice' | 'prediction-check'
  result: DiagnosticResult
  text: string
  tags: string[]
  tests: boolean
}

interface Diagnostic {
  items: DiagnosticItem[]
  next?: DiagnosticNext
  direction?: 'harder' | 'easier'
}

interface ItemRow {
  kind: 'practice' | 'prediction-check'
  text: string
  status: string
  outcome: string | null
  tags: string | null
  tests: number
}

function resultOf(row: ItemRow): DiagnosticResult {
  if (row.kind === 'prediction-check') {
    if (row.status === 'pending') return 'open'
    return row.status === 'answered' ? 'solved' : 'missed'
  }
  if (row.status === 'skipped' || row.status === 'revealed') return 'missed'
  if (row.status !== 'submitted' || row.outcome === null) return 'open'
  return row.outcome === 'solved' ? 'solved' : 'missed'
}

function diagnosticItems(db: DatabaseSync, chatId: string): DiagnosticItem[] {
  const rows = db
    .prepare(
      `SELECT 'practice' AS kind, p.statement AS text, p.status AS status, a.outcome AS outcome,
              (SELECT json_group_array(tag) FROM concept_tags WHERE problem_id = p.id) AS tags,
              EXISTS (SELECT 1 FROM practice_tests WHERE problem_id = p.id) AS tests,
              p.created_at AS at
       FROM practice_problems p LEFT JOIN practice_attempts a ON a.problem_id = p.id
       WHERE p.chat_id = ?
       UNION ALL
       SELECT 'prediction-check', t.question, t.outcome, NULL,
              CASE WHEN t.tag IS NULL THEN '[]' ELSE json_array(t.tag) END, 0, t.created_at
       FROM teaching_checks t JOIN prediction_checks pc ON pc.check_id = t.id
       WHERE t.chat_id = ?
       ORDER BY at ASC`,
    )
    .all(chatId, chatId) as unknown as ItemRow[]
  return rows.map((row) => ({
    kind: row.kind,
    result: resultOf(row),
    text: row.text,
    tags: JSON.parse(row.tags ?? '[]') as string[],
    tests: row.tests === 1,
  }))
}

function bracket(
  items: readonly DiagnosticItem[],
  options: { probes: boolean; turns: number },
): Omit<Diagnostic, 'items'> {
  const last = items.at(-1)
  const direction =
    last === undefined || last.result === 'open'
      ? {}
      : { direction: last.result === 'solved' ? ('harder' as const) : ('easier' as const) }
  if (items.some((item) => item.result === 'open')) return direction
  if (items.length === 0) return { next: 'practice' }
  const bracketed =
    items.some((item) => item.result === 'solved') && items.some((item) => item.result === 'missed')
  if (
    items.length >= MAX_ITEMS ||
    (items.length >= MIN_ITEMS && bracketed) ||
    options.turns >= PLAN_TURN_CAP - ITEM_TURNS
  ) {
    return { ...direction, next: 'draft' }
  }
  const probe = options.probes && last?.kind === 'practice' && items.some((item) => item.tests)
  return { ...direction, next: probe ? 'prediction-check' : 'practice' }
}

function readDiagnostic(
  db: DatabaseSync,
  chatId: string,
  options: { probes: boolean; turns: number },
): Diagnostic {
  const items = diagnosticItems(db, chatId)
  return { items, ...bracket(items, options) }
}

export { PLAN_TURN_CAP, readDiagnostic }
export type { Diagnostic, DiagnosticItem, DiagnosticResult }
