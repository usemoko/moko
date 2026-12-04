import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import type { PolicyGeneration, PolicyGenerationReason } from '@moko/agent-contract/teaching-policy'

import { DIAL_ORDER, TEACHING_DIALS } from './policy-renderer.js'
import type { TeachingDial } from './policy-renderer.js'
import type { ReuseAttempt } from './reuse.js'
import { projectScopeState } from './scope-state.js'
import type { PolicyBody, PolicyScope, TeachingPolicyStore } from './teaching-policy.js'

type GenerationTrigger = 'reuse' | 'goal' | 'profile'

const GENERATION_ATTEMPT_LIMIT = 8
const GENERATION_ATTEMPT_TEXT_BUDGET = 12_000
const GENERATION_ANALYSIS_CAP = 800
const GENERATION_REASON_CAP = 200
const REDUCE_SUPPORT_FLOOR = 2

interface GenerationAttempt {
  attemptId: string
  originProject: string
  statement: string
  response: string
  feedback: string | null
  help: 'independent' | 'assisted'
  outcome: 'solved' | 'partial' | 'not_yet' | 'unknown'
  tags: string[]
}

interface GenerationProfileEntry {
  id: string
  text: string
  citable: boolean
}

interface GenerationInputs {
  scope: PolicyScope
  project?: { title: string; goal: string; path: string[] }
  topic?: string
  tags: string[]
  attempts: GenerationAttempt[]
  profile: GenerationProfileEntry[]
  locked: { dial: TeachingDial; tag: string | null; level: string }[]
  firstRun: boolean
}

interface ProposedValue {
  dial: string
  level: string
  citedIds: string[]
  reason: string
  tag?: string
}

interface DroppedValue {
  value: ProposedValue
  why: string
}

type ApplyResult =
  | { ok: true; snapshotId: string; kept: PolicyGenerationReason[]; dropped: DroppedValue[] }
  | { ok: false; error: string; dropped: DroppedValue[] }

interface PolicyGenerationRuns {
  inputs: (
    scope: PolicyScope,
    reused: readonly ReuseAttempt[],
    profile?: readonly GenerationProfileEntry[],
  ) => GenerationInputs | undefined
  seenAttemptIds: (scope: PolicyScope) => Set<string>
  hasReplies: (scope: PolicyScope) => boolean
  begin: (scope: PolicyScope, trigger: GenerationTrigger, attemptIds: readonly string[]) => string
  fail: (runId: string, error: string) => void
  apply: (
    runId: string,
    inputs: GenerationInputs,
    output: { model: string; analysis: string; values: readonly ProposedValue[] },
  ) => ApplyResult
  summary: (scope: PolicyScope) => { generation?: PolicyGeneration; generationFailedAt?: number }
  cueFor: (chatId: string) => { messageId: number; snapshotId: string } | undefined
}

interface RunRow {
  id: string
  trigger: GenerationTrigger
  status: 'running' | 'applied' | 'failed'
  started_at: number
  finished_at: number | null
  model: string | null
  snapshot_id: string | null
  analysis: string | null
  attempt_ids: string
  reasons: string | null
}

function migratePolicyGeneration(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE policy_generation_runs (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
      chat_id TEXT REFERENCES chats(id) ON DELETE CASCADE,
      trigger TEXT NOT NULL CHECK (trigger IN ('reuse', 'goal', 'profile')),
      status TEXT NOT NULL CHECK (status IN ('running', 'applied', 'failed')),
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      error TEXT,
      model TEXT,
      snapshot_id TEXT,
      analysis TEXT,
      attempt_ids TEXT NOT NULL,
      reasons TEXT,
      CHECK ((project_id IS NULL) <> (chat_id IS NULL))
    );
    CREATE INDEX policy_generation_runs_project ON policy_generation_runs(project_id);
    CREATE INDEX policy_generation_runs_chat ON policy_generation_runs(chat_id);
  `)
}

function scopeColumn(scope: PolicyScope): 'project_id' | 'chat_id' {
  return scope.kind === 'project' ? 'project_id' : 'chat_id'
}

function capText(text: string, cap: number): string {
  const trimmed = text.trim()
  return trimmed.length <= cap ? trimmed : `${trimmed.slice(0, cap - 1)}…`
}

function isDial(value: string): value is TeachingDial {
  return Object.hasOwn(TEACHING_DIALS, value)
}

function levelsOf(dial: TeachingDial): readonly string[] {
  return TEACHING_DIALS[dial].levels
}

function attemptSize(attempt: GenerationAttempt): number {
  return (
    attempt.statement.length +
    attempt.response.length +
    attempt.originProject.length +
    (attempt.feedback?.length ?? 0)
  )
}

function boundValues(
  inputs: GenerationInputs,
  values: readonly ProposedValue[],
): { kept: PolicyGenerationReason[]; dropped: DroppedValue[] } {
  const attempts = new Map(inputs.attempts.map((attempt) => [attempt.attemptId, attempt]))
  const profile = new Map(inputs.profile.map((entry) => [entry.id, entry]))
  const kept: PolicyGenerationReason[] = []
  const dropped: DroppedValue[] = []
  const drop = (value: ProposedValue, why: string): void => {
    dropped.push({ value, why })
  }
  for (const value of values) {
    if (!isDial(value.dial)) {
      drop(value, 'unknown dial')
      continue
    }
    const dial = value.dial
    const spec = TEACHING_DIALS[dial]
    const levels = levelsOf(dial)
    const tag = value.tag ?? null
    if (!levels.includes(value.level)) {
      drop(value, 'unknown level')
      continue
    }
    if ((spec.learnerOnly as readonly string[]).includes(value.level)) {
      drop(value, 'learner-only level')
      continue
    }
    if (tag !== null && (inputs.firstRun || !inputs.tags.includes(tag))) {
      drop(value, inputs.firstRun ? 'first run sets scope-wide values only' : 'unknown tag')
      continue
    }
    if (
      inputs.locked.some((lock) => lock.dial === dial && (lock.tag === null || lock.tag === tag))
    ) {
      drop(value, 'locked dial')
      continue
    }
    if (kept.some((entry) => entry.dial === dial && entry.tag === tag)) {
      drop(value, 'duplicate value')
      continue
    }
    const step = levels.indexOf(value.level) - levels.indexOf(spec.defaultLevel)
    if (step === 0 || Math.abs(step) > 1) {
      drop(value, step === 0 ? 'same as default' : 'more than one step from default')
      continue
    }
    const citedIds = [...new Set(value.citedIds)]
    if (citedIds.length === 0 || citedIds.some((id) => !attempts.has(id) && !profile.has(id))) {
      drop(value, 'cites unknown evidence')
      continue
    }
    const supporting =
      step < 0
        ? citedIds.filter((id) => {
            const attempt = attempts.get(id)
            if (attempt !== undefined) {
              return attempt.outcome === 'partial' || attempt.outcome === 'not_yet'
            }
            return profile.get(id)?.citable === true
          }).length
        : citedIds.filter((id) => {
            const attempt = attempts.get(id)
            return attempt?.help === 'independent' && attempt.outcome === 'solved'
          }).length
    if (supporting < (step < 0 ? 1 : REDUCE_SUPPORT_FLOOR)) {
      drop(value, 'not enough cited evidence')
      continue
    }
    kept.push({
      dial,
      tag,
      level: value.level,
      citedIds,
      reason: capText(value.reason, GENERATION_REASON_CAP),
    })
  }
  return { kept, dropped }
}

function createPolicyGenerationRuns(
  db: DatabaseSync,
  policy: TeachingPolicyStore,
): PolicyGenerationRuns {
  const runsOf = (scope: PolicyScope, status?: RunRow['status']): RunRow[] =>
    db
      .prepare(
        `SELECT * FROM policy_generation_runs WHERE ${scopeColumn(scope)} = ?
         ${status === undefined ? '' : 'AND status = ?'} ORDER BY rowid ASC`,
      )
      .all(...(status === undefined ? [scope.id] : [scope.id, status])) as unknown as RunRow[]

  const finish = (runId: string, fields: Record<string, string | number | null>): void => {
    const names = Object.keys(fields)
    db.prepare(
      `UPDATE policy_generation_runs SET finished_at = ?, ${names.map((name) => `${name} = ?`).join(', ')}
       WHERE id = ?`,
    ).run(Date.now(), ...Object.values(fields), runId)
  }

  const inputs = (
    scope: PolicyScope,
    reused: readonly ReuseAttempt[],
    profile: readonly GenerationProfileEntry[] = [],
  ): GenerationInputs | undefined => {
    if (!policy.hasScope(scope)) return undefined
    const tags = policy.tags(scope)
    const facts = projectScopeState(db, scope, reused).priorKnowledge
    const attempts: GenerationAttempt[] = []
    let remaining = GENERATION_ATTEMPT_TEXT_BUDGET
    for (const attempt of reused) {
      if (attempts.length === GENERATION_ATTEMPT_LIMIT) break
      const fact = facts.find((entry) => entry.attemptId === attempt.attemptId)
      if (fact === undefined) continue
      const candidate: GenerationAttempt = {
        attemptId: attempt.attemptId,
        originProject: attempt.originProject,
        statement: attempt.statement,
        response: attempt.response,
        feedback: attempt.feedback,
        help: fact.help,
        outcome: fact.outcome,
        tags: fact.tags,
      }
      const size = attemptSize(candidate)
      if (size > remaining) continue
      attempts.push(candidate)
      remaining -= size
    }
    const locked: GenerationInputs['locked'] = []
    for (const tag of [null, ...tags]) {
      for (const dial of DIAL_ORDER) {
        const resolved = policy.resolve(scope, dial, tag ?? undefined)
        if (!resolved.locked) continue
        if (tag !== null && locked.some((lock) => lock.dial === dial && lock.tag === null)) continue
        locked.push({ dial, tag, level: resolved.level })
      }
    }
    const base = {
      scope,
      tags,
      attempts,
      profile: [...profile],
      locked,
      firstRun: runsOf(scope, 'applied').length === 0,
    }
    if (scope.kind === 'project') {
      const row = db
        .prepare('SELECT title, goal, path FROM projects WHERE id = ?')
        .get(scope.id) as { title: string; goal: string; path: string } | undefined
      if (row === undefined) return undefined
      return { ...base, project: { title: row.title, goal: row.goal, path: JSON.parse(row.path) } }
    }
    const chat = db.prepare('SELECT title FROM chats WHERE id = ?').get(scope.id) as
      | { title: string }
      | undefined
    if (chat === undefined) return undefined
    return { ...base, ...(chat.title !== '' ? { topic: chat.title } : {}) }
  }

  const apply: PolicyGenerationRuns['apply'] = (runId, runInputs, output) => {
    const { scope } = runInputs
    const fresh = inputs(scope, [], runInputs.profile)
    const bounded = boundValues(
      fresh === undefined ? runInputs : { ...runInputs, locked: fresh.locked, tags: fresh.tags },
      output.values,
    )
    if (bounded.kept.length === 0) {
      const error = 'no valid values left'
      finish(runId, { status: 'failed', error, model: output.model })
      return { ok: false, error, dropped: bounded.dropped }
    }
    const body = JSON.parse(JSON.stringify(policy.current(scope).body)) as PolicyBody
    const sets = [body.scope, ...Object.values(body.tags)]
    for (const set of sets) {
      for (const dial of DIAL_ORDER) delete set[dial]?.generated
    }
    for (const value of bounded.kept) {
      const set = value.tag === null ? body.scope : (body.tags[value.tag] ??= {})
      set[value.dial] = {
        ...set[value.dial],
        generated: { level: value.level, citedIds: value.citedIds },
      }
    }
    const analysis = capText(output.analysis, GENERATION_ANALYSIS_CAP)
    const written = policy.write(scope, body, {
      trigger: 'generated',
      model: output.model,
      ...(analysis !== '' ? { analysis } : {}),
    })
    if (!written.ok) {
      finish(runId, { status: 'failed', error: written.error, model: output.model })
      return { ok: false, error: written.error, dropped: bounded.dropped }
    }
    finish(runId, {
      status: 'applied',
      error: null,
      model: output.model,
      snapshot_id: written.snapshot.id,
      analysis,
      reasons: JSON.stringify(bounded.kept),
    })
    return {
      ok: true,
      snapshotId: written.snapshot.id,
      kept: bounded.kept,
      dropped: bounded.dropped,
    }
  }

  const summary: PolicyGenerationRuns['summary'] = (scope) => {
    const runs = runsOf(scope)
    const applied = runs.filter((run) => run.status === 'applied').at(-1)
    const failed = runs.filter((run) => run.status === 'failed').at(-1)
    return {
      ...(applied !== undefined
        ? {
            generation: {
              snapshotId: applied.snapshot_id!,
              at: applied.finished_at ?? applied.started_at,
              trigger: applied.trigger,
              model: applied.model!,
              analysis: applied.analysis ?? '',
              reasons: JSON.parse(applied.reasons ?? '[]') as PolicyGenerationReason[],
            },
          }
        : {}),
      ...(failed !== undefined && (applied === undefined || failed.started_at >= applied.started_at)
        ? { generationFailedAt: failed.finished_at ?? failed.started_at }
        : {}),
    }
  }

  const cueFor: PolicyGenerationRuns['cueFor'] = (chatId) => {
    const scope = policy.scopeForChat(chatId)
    if (scope === undefined) return undefined
    const column = scopeColumn(scope)
    const row = db
      .prepare(
        `SELECT m.id AS message_id, s.id AS snapshot_id, m.chat_id AS chat_id
         FROM messages m
         JOIN chats c ON c.id = m.chat_id
         JOIN policy_snapshots s ON s.id = json_extract(m.trace, '$.policySnapshotId')
         WHERE m.role = 'assistant' AND m.trace IS NOT NULL
           AND ${scope.kind === 'project' ? 'c.project_id' : 'c.id'} = ?
           AND s.${column} = ?
           AND s.rowid >= (
             SELECT MIN(rowid) FROM policy_snapshots WHERE ${column} = ? AND trigger = 'generated'
           )
         ORDER BY m.id ASC LIMIT 1`,
      )
      .get(scope.id, scope.id, scope.id) as
      | { message_id: number; snapshot_id: string; chat_id: string }
      | undefined
    if (row === undefined || row.chat_id !== chatId) return undefined
    return { messageId: row.message_id, snapshotId: row.snapshot_id }
  }

  return {
    inputs,
    seenAttemptIds: (scope) =>
      new Set(runsOf(scope).flatMap((run) => JSON.parse(run.attempt_ids) as string[])),
    hasReplies: (scope) =>
      db
        .prepare(
          `SELECT 1 FROM messages m JOIN chats c ON c.id = m.chat_id
           WHERE m.role = 'assistant' AND ${scope.kind === 'project' ? 'c.project_id' : 'c.id'} = ?
           LIMIT 1`,
        )
        .get(scope.id) !== undefined,
    begin: (scope, trigger, attemptIds) => {
      const id = randomUUID()
      db.prepare(
        `INSERT INTO policy_generation_runs
           (id, project_id, chat_id, trigger, status, started_at, attempt_ids)
         VALUES (?, ?, ?, ?, 'running', ?, ?)`,
      ).run(
        id,
        scope.kind === 'project' ? scope.id : null,
        scope.kind === 'chat' ? scope.id : null,
        trigger,
        Date.now(),
        JSON.stringify([...attemptIds]),
      )
      return id
    },
    fail: (runId, error) => finish(runId, { status: 'failed', error }),
    apply,
    summary,
    cueFor,
  }
}

export {
  GENERATION_ANALYSIS_CAP,
  GENERATION_ATTEMPT_LIMIT,
  GENERATION_ATTEMPT_TEXT_BUDGET,
  createPolicyGenerationRuns,
  migratePolicyGeneration,
}
export type {
  ApplyResult,
  GenerationAttempt,
  GenerationInputs,
  GenerationProfileEntry,
  GenerationTrigger,
  PolicyGenerationRuns,
  ProposedValue,
}
