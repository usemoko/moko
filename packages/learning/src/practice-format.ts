import type { DatabaseSync } from 'node:sqlite'

import type { AttemptOutcome } from '@moko/agent-contract'
import { PracticeFormatSchema, PROBLEM_FORMATS } from '@moko/agent-contract/practice-format'
import type { PracticeFormat, ProblemFormatKind } from '@moko/agent-contract/practice-format'
import type { TeachingDialLevelOf } from '@moko/agent-contract/teaching-dials'

import { projectScopeState } from './scope-state.js'
import type { Scope } from './scope-state.js'

type GuidanceLevel = TeachingDialLevelOf<'guidance'>

interface FormatAttempt {
  format: ProblemFormatKind
  help: 'independent' | 'assisted'
  outcome: AttemptOutcome | 'unknown'
}

interface FormatPlan {
  byTag: Record<string, ProblemFormatKind>
  fallback: ProblemFormatKind
}

interface FormatRow {
  format: string | null
  format_payload: string | null
}

const FORMAT_LABELS: Record<ProblemFormatKind, string> = {
  worked_example: 'worked example',
  parsons: 'Parsons problem',
  completion: 'completion problem',
  blank: 'blank problem',
  choice: 'multiple-choice problem',
}

const FORMAT_INSTRUCTIONS: Record<ProblemFormatKind, string> = {
  worked_example:
    'worked_example: pass format {kind: "worked_example", example: {statement, solution}} with a fully worked similar case; the learner then solves the statement.',
  parsons:
    'parsons: pass format {kind: "parsons", lines} with the prepared solution split into its lines in the correct order (joined with newlines they must equal the solution). The learner reorders them.',
  completion:
    'completion: pass format {kind: "completion", skeleton} with the prepared solution where 1 to 6 key parts are replaced by ___ (each blank within one line). The learner fills the blanks.',
  blank: 'blank: pass no format, or format {kind: "blank"}.',
  choice:
    'choice: pass format {kind: "choice", options} with 2 to 5 short, distinct options, exactly one correct. Make each wrong option a mistake a learner at this level would plausibly make, so the pick and their reasoning show how they think. Put the correct option, word for word, in the prepared solution, then why it is right and what each wrong option reveals. Give no tests. The statement asks one focused question; do not ask them to write code or explain a whole approach.',
}

function migratePracticeFormat(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE practice_problems ADD COLUMN format TEXT
      CHECK (format IN ('worked_example', 'parsons', 'completion', 'blank'));
    ALTER TABLE practice_problems ADD COLUMN format_payload TEXT;
  `)
}

function writeProblemFormat(db: DatabaseSync, problemId: string, format: PracticeFormat): void {
  db.prepare('UPDATE practice_problems SET format = ?, format_payload = ? WHERE id = ?').run(
    format.kind === 'choice' ? null : format.kind,
    JSON.stringify(format),
    problemId,
  )
}

function readProblemFormat(db: DatabaseSync, problemId: string): PracticeFormat | undefined {
  const row = db
    .prepare('SELECT format, format_payload FROM practice_problems WHERE id = ?')
    .get(problemId) as FormatRow | undefined
  if (row?.format_payload === null || row?.format_payload === undefined) return undefined
  const parsed: unknown = PracticeFormatSchema(JSON.parse(row.format_payload))
  return PracticeFormatSchema.allows(parsed) ? parsed : undefined
}

function problemFormatKind(db: DatabaseSync, problemId: string): ProblemFormatKind {
  if (readProblemFormat(db, problemId)?.kind === 'choice') {
    return 'choice'
  }
  const row = db.prepare('SELECT format FROM practice_problems WHERE id = ?').get(problemId) as
    | FormatRow
    | undefined
  const kind = PROBLEM_FORMATS.find((format) => format === row?.format)
  return kind ?? 'blank'
}

function isMiddle(format: ProblemFormatKind): boolean {
  return format === 'parsons' || format === 'completion'
}

function middleStep(trail: readonly FormatAttempt[]): ProblemFormatKind {
  let run: FormatAttempt[] = []
  for (const attempt of trail) {
    run = isMiddle(attempt.format) ? [...run, attempt] : []
  }
  const latest = run.at(-1)
  if (latest === undefined) return 'parsons'
  if (latest.format === 'parsons' && latest.help === 'independent' && latest.outcome === 'solved') {
    return 'completion'
  }
  if (
    latest.format === 'completion' &&
    (latest.outcome === 'partial' || latest.outcome === 'not_yet')
  ) {
    return 'parsons'
  }
  return latest.format
}

function deriveFormat(guidance: GuidanceLevel, trail: readonly FormatAttempt[]): ProblemFormatKind {
  if (guidance === 'worked_example') return 'worked_example'
  if (guidance === 'completion') return middleStep(trail)
  return 'blank'
}

function mostSupported(formats: readonly ProblemFormatKind[]): ProblemFormatKind | undefined {
  const indexes = formats.map((format) => PROBLEM_FORMATS.indexOf(format))
  return indexes.length === 0 ? undefined : PROBLEM_FORMATS[Math.min(...indexes)]
}

function requiredFormat(plan: FormatPlan, tags: readonly string[]): ProblemFormatKind {
  const known = tags.flatMap((tag) => plan.byTag[tag] ?? [])
  return mostSupported(known) ?? plan.fallback
}

function planFormats(
  db: DatabaseSync,
  scope: Scope,
  guidanceFor: (tag?: string) => GuidanceLevel,
): FormatPlan {
  const byTag: Record<string, ProblemFormatKind> = {}
  for (const state of projectScopeState(db, scope).byTag) {
    const trail = state.attempts
      .filter((attempt) => !attempt.reused)
      .map((attempt) => ({
        format: problemFormatKind(db, attempt.problemId),
        help: attempt.help,
        outcome: attempt.outcome,
      }))
      .filter((attempt) => attempt.format !== 'choice')
    byTag[state.tag] = deriveFormat(guidanceFor(state.tag), trail)
  }
  return { byTag, fallback: deriveFormat(guidanceFor(), []) }
}

function formatGuidance(plan: FormatPlan): string | undefined {
  const needed = new Set([plan.fallback, ...Object.values(plan.byTag)])
  if (needed.size === 1 && needed.has('blank')) return undefined
  const lines = [
    'Problem format (required; derived from the concept tag; the sidecar rejects any other format):',
    ...Object.entries(plan.byTag).map(([tag, format]) => `- ${tag}: ${FORMAT_LABELS[format]}`),
    `- any new tag: ${FORMAT_LABELS[plan.fallback]}`,
    'With several tags, use the most supported of their formats (worked example, then Parsons, then completion, then blank).',
  ]
  for (const format of PROBLEM_FORMATS) {
    if (needed.has(format)) lines.push(`- ${FORMAT_INSTRUCTIONS[format]}`)
  }
  return lines.join('\n')
}

export {
  deriveFormat,
  FORMAT_LABELS,
  formatGuidance,
  migratePracticeFormat,
  planFormats,
  readProblemFormat,
  requiredFormat,
  writeProblemFormat,
}
export type { FormatAttempt, FormatPlan }
