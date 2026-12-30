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
}

interface Diagnostic {
  items: DiagnosticItem[]
  next?: DiagnosticNext
  direction?: 'harder' | 'easier'
  thread?: string
  basis?: DiagnosticItem
}

interface ItemRow {
  kind: 'practice' | 'prediction-check'
  text: string
  status: string
  outcome: string | null
  tags: string | null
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
              p.created_at AS at
       FROM practice_problems p LEFT JOIN practice_attempts a ON a.problem_id = p.id
       WHERE p.chat_id = ?
       UNION ALL
       SELECT 'prediction-check', t.question, t.outcome, NULL,
              CASE WHEN t.tag IS NULL THEN '[]' ELSE json_array(t.tag) END, t.created_at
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
  }))
}

interface BracketOptions {
  probes: boolean
  turns: number
  threads?: readonly string[]
}

const threadOfItem = (threads: readonly string[], index: number): string | undefined =>
  threads.length < 2 ? undefined : threads[index % threads.length]

function bracket(
  items: readonly DiagnosticItem[],
  options: BracketOptions,
): Omit<Diagnostic, 'items'> {
  const threads = options.threads ?? []
  const thread = threadOfItem(threads, items.length)
  if (thread !== undefined) {
    const own = items.filter((_, index) => threadOfItem(threads, index) === thread)
    return {
      ...bracketed(items, options, own.at(-1), Math.min(MAX_ITEMS, threads.length * 2)),
      thread,
    }
  }
  return bracketed(items, options, items.at(-1), 0)
}

function bracketed(
  items: readonly DiagnosticItem[],
  options: BracketOptions,
  last: DiagnosticItem | undefined,
  threadedMin: number,
): Omit<Diagnostic, 'items'> {
  const direction =
    last === undefined || last.result === 'open'
      ? {}
      : {
          direction: last.result === 'solved' ? ('harder' as const) : ('easier' as const),
          basis: last,
        }
  if (items.some((item) => item.result === 'open')) return direction
  if (items.length === 0) return { next: 'practice' }
  const spans =
    items.some((item) => item.result === 'solved') && items.some((item) => item.result === 'missed')
  if (
    items.length >= MAX_ITEMS ||
    (items.length >= Math.max(MIN_ITEMS, threadedMin) && spans) ||
    options.turns >= PLAN_TURN_CAP - ITEM_TURNS
  ) {
    return { ...direction, next: 'draft' }
  }
  const probe = options.probes && threadedMin === 0 && items.at(-1)?.kind === 'practice'
  return { ...direction, next: probe ? 'prediction-check' : 'practice' }
}

function readDiagnostic(db: DatabaseSync, chatId: string, options: BracketOptions): Diagnostic {
  const items = diagnosticItems(db, chatId)
  return { items, ...bracket(items, options) }
}

export { PLAN_TURN_CAP, readDiagnostic }
export type { Diagnostic, DiagnosticItem, DiagnosticResult }
