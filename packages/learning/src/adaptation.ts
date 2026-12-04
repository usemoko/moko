import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import type { AdaptationNote } from '@moko/agent-contract'

import { TEACHING_DIALS } from './policy-renderer.js'
import type { AnyDialLevel } from './policy-renderer.js'
import { problemTags, projectScopeState, scopeOfChat } from './scope-state.js'
import type { Scope, ScopeAttempt } from './scope-state.js'
import type { DialSet, PolicyBody, PolicySnapshot, TeachingPolicyStore } from './teaching-policy.js'

type AdaptiveDial = AdaptationNote['dial']
type AdaptationReason = AdaptationNote['reason']
type MoveReason = Exclude<AdaptationReason, 'correction'>

interface DialPosition {
  level: AnyDialLevel
  locked: boolean
}

interface AdaptedValue {
  level: AnyDialLevel
  citedIds: string[]
}

interface AdaptationPolicy {
  position: (scope: Scope, dial: AdaptiveDial, tag: string) => DialPosition
  adapted: (scope: Scope, dial: AdaptiveDial, tag: string) => AdaptedValue | undefined
  writeAdapted: (
    scope: Scope,
    dial: AdaptiveDial,
    tag: string,
    value: AdaptedValue | undefined,
    trigger: 'adapted' | 'correction',
  ) => boolean
  lock: (scope: Scope, dial: AdaptiveDial, tag: string, level: AnyDialLevel) => boolean
}

interface RuleMove {
  dial: AdaptiveDial
  from: AnyDialLevel
  to: AnyDialLevel
  reason: MoveReason
  citedIds: string[]
}

interface AdaptationStore {
  afterFeedback: (chatId: string, attemptId: string) => void
  afterCorrection: (chatId: string, attemptId: string) => void
  announce: (chatId: string, messageId: number) => void
  latestAnnounced: (chatId: string) => AdaptationNote[]
  forChat: (chatId: string) => Map<number, AdaptationNote[]>
  undo: (chatId: string, noteId: string) => AdaptationNote | undefined
}

interface AdaptationRow {
  id: string
  chat_id: string
  scope_kind: Scope['kind']
  scope_id: string
  tag: string
  dial: AdaptiveDial
  from_level: AnyDialLevel
  to_level: AnyDialLevel
  reason: AdaptationReason
  cited_ids: string
  previous: string | null
  reverted: number
  message_id: number | null
  undone_at: number | null
}

const MORE_SUPPORT = -1
const LESS_SUPPORT = 1
const STICKING_WINDOW = 3
const STICKING_THRESHOLD = 2
const DEMONSTRATED_WINDOW = 2

function migrateAdaptation(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE adaptations (
      id TEXT PRIMARY KEY NOT NULL,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      scope_kind TEXT NOT NULL CHECK (scope_kind IN ('project', 'chat')),
      scope_id TEXT NOT NULL,
      tag TEXT NOT NULL,
      dial TEXT NOT NULL CHECK (dial IN ('guidance', 'hint_start')),
      from_level TEXT NOT NULL,
      to_level TEXT NOT NULL,
      reason TEXT NOT NULL CHECK (reason IN ('sticking-point', 'demonstrated', 'correction')),
      cited_ids TEXT NOT NULL,
      previous TEXT,
      reverted INTEGER NOT NULL DEFAULT 0,
      message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      undone_at INTEGER
    );
    CREATE INDEX idx_adaptations_scope_tag ON adaptations(scope_kind, scope_id, tag);
    CREATE INDEX idx_adaptations_chat ON adaptations(chat_id, message_id);
  `)
}

function isStruggling(attempt: ScopeAttempt): boolean {
  return attempt.outcome === 'partial' || attempt.outcome === 'not_yet'
}

function isIndependentSolve(attempt: ScopeAttempt): boolean {
  return attempt.help === 'independent' && attempt.outcome === 'solved'
}

function step(
  dial: AdaptiveDial,
  position: DialPosition,
  direction: number,
): AnyDialLevel | undefined {
  if (position.locked) return undefined
  const spec = TEACHING_DIALS[dial]
  const levels: readonly AnyDialLevel[] = spec.levels
  const learnerOnly: readonly AnyDialLevel[] = spec.learnerOnly
  const index = levels.indexOf(position.level)
  if (index === -1) return undefined
  const next = levels[index + direction]
  return next === undefined || learnerOnly.includes(next) ? undefined : next
}

function evaluateRule(
  window: readonly ScopeAttempt[],
  position: (dial: AdaptiveDial) => DialPosition,
): RuleMove | undefined {
  const recent = window.slice(-STICKING_WINDOW)
  const struggling = recent.filter(isStruggling)
  let reason: MoveReason
  let order: AdaptiveDial[]
  let cited: ScopeAttempt[]
  let direction: number
  if (struggling.length >= STICKING_THRESHOLD) {
    reason = 'sticking-point'
    cited = struggling
    direction = MORE_SUPPORT
    order = struggling.every((attempt) => attempt.help === 'assisted')
      ? ['hint_start', 'guidance']
      : ['guidance', 'hint_start']
  } else {
    const last = window.slice(-DEMONSTRATED_WINDOW)
    if (last.length < DEMONSTRATED_WINDOW || !last.every(isIndependentSolve)) return undefined
    reason = 'demonstrated'
    cited = last
    direction = LESS_SUPPORT
    order = ['guidance', 'hint_start']
  }
  for (const dial of order) {
    const current = position(dial)
    const to = step(dial, current, direction)
    if (to !== undefined) {
      return {
        dial,
        from: current.level,
        to,
        reason,
        citedIds: cited.map((attempt) => attempt.attemptId),
      }
    }
  }
  return undefined
}

function moveHolds(reason: MoveReason, cited: readonly ScopeAttempt[]): boolean {
  return reason === 'sticking-point'
    ? cited.filter(isStruggling).length >= STICKING_THRESHOLD
    : cited.length >= DEMONSTRATED_WINDOW && cited.every(isIndependentSolve)
}

function toNote(row: AdaptationRow): AdaptationNote {
  return {
    id: row.id,
    tag: row.tag,
    dial: row.dial,
    from: row.from_level,
    to: row.to_level,
    reason: row.reason,
    attemptIds: JSON.parse(row.cited_ids) as string[],
    undone: row.undone_at !== null,
  }
}

function createAdaptationStore(db: DatabaseSync, policy: AdaptationPolicy): AdaptationStore {
  const standingMoves = (scope: Scope, tag: string): AdaptationRow[] =>
    db
      .prepare(
        `SELECT * FROM adaptations
         WHERE scope_kind = ? AND scope_id = ? AND tag = ? AND reason <> 'correction' AND reverted = 0
         ORDER BY rowid ASC`,
      )
      .all(scope.kind, scope.id, tag) as unknown as AdaptationRow[]

  const tagAttempts = (scope: Scope, tag: string): ScopeAttempt[] =>
    projectScopeState(db, scope).byTag.find((state) => state.tag === tag)?.attempts ?? []

  const freshWindow = (scope: Scope, tag: string, attempts: ScopeAttempt[]): ScopeAttempt[] => {
    const last = standingMoves(scope, tag).at(-1)
    if (last === undefined) return attempts
    const cited = JSON.parse(last.cited_ids) as string[]
    const end = Math.max(
      ...attempts.map((attempt, index) => (cited.includes(attempt.attemptId) ? index : -1)),
    )
    return attempts.slice(end + 1)
  }

  const record = (
    chatId: string,
    scope: Scope,
    tag: string,
    move: RuleMove | (Omit<RuleMove, 'reason'> & { reason: 'correction' }),
    previous: AdaptedValue | undefined,
  ): void => {
    db.prepare(
      `INSERT INTO adaptations
         (id, chat_id, scope_kind, scope_id, tag, dial, from_level, to_level, reason, cited_ids, previous, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      randomUUID(),
      chatId,
      scope.kind,
      scope.id,
      tag,
      move.dial,
      move.from,
      move.to,
      move.reason,
      JSON.stringify(move.citedIds),
      previous === undefined ? null : JSON.stringify(previous),
      Date.now(),
    )
  }

  const adapt = (chatId: string, scope: Scope, tag: string): void => {
    const window = freshWindow(scope, tag, tagAttempts(scope, tag))
    const move = evaluateRule(window, (dial) => policy.position(scope, dial, tag))
    if (move === undefined) return
    const previous = policy.adapted(scope, move.dial, tag)
    const written = policy.writeAdapted(
      scope,
      move.dial,
      tag,
      { level: move.to, citedIds: move.citedIds },
      'adapted',
    )
    if (written) record(chatId, scope, tag, move, previous)
  }

  const revertUnsupported = (chatId: string, scope: Scope, tag: string, attemptId: string) => {
    const attempts = tagAttempts(scope, tag)
    const byId = new Map(attempts.map((attempt) => [attempt.attemptId, attempt]))
    for (const move of standingMoves(scope, tag).reverse()) {
      const cited = JSON.parse(move.cited_ids) as string[]
      if (!cited.includes(attemptId)) continue
      const evidence = cited.flatMap((id) => byId.get(id) ?? [])
      if (moveHolds(move.reason as MoveReason, evidence)) continue
      if (policy.adapted(scope, move.dial, tag)?.level !== move.to_level) continue
      const previous =
        move.previous === null ? undefined : (JSON.parse(move.previous) as AdaptedValue)
      if (!policy.writeAdapted(scope, move.dial, tag, previous, 'correction')) continue
      db.prepare('UPDATE adaptations SET reverted = 1 WHERE id = ?').run(move.id)
      record(
        chatId,
        scope,
        tag,
        {
          dial: move.dial,
          from: move.to_level,
          to: move.from_level,
          reason: 'correction',
          citedIds: [attemptId],
        },
        undefined,
      )
    }
  }

  const tagsOfAttempt = (attemptId: string): string[] => {
    const row = db
      .prepare('SELECT problem_id FROM practice_attempts WHERE id = ?')
      .get(attemptId) as { problem_id: string } | undefined
    return row === undefined ? [] : problemTags(db, row.problem_id)
  }

  const readRow = (chatId: string, noteId: string): AdaptationRow | undefined =>
    db.prepare('SELECT * FROM adaptations WHERE chat_id = ? AND id = ?').get(chatId, noteId) as
      | AdaptationRow
      | undefined

  return {
    afterFeedback: (chatId, attemptId) => {
      const scope = scopeOfChat(db, chatId)
      if (scope === undefined) return
      for (const tag of tagsOfAttempt(attemptId)) adapt(chatId, scope, tag)
    },
    afterCorrection: (chatId, attemptId) => {
      const scope = scopeOfChat(db, chatId)
      if (scope === undefined) return
      for (const tag of tagsOfAttempt(attemptId)) {
        revertUnsupported(chatId, scope, tag, attemptId)
        adapt(chatId, scope, tag)
      }
    },
    announce: (chatId, messageId) => {
      db.prepare(
        'UPDATE adaptations SET message_id = ? WHERE chat_id = ? AND message_id IS NULL',
      ).run(messageId, chatId)
    },
    latestAnnounced: (chatId) => {
      const rows = db
        .prepare(
          `SELECT * FROM adaptations
           WHERE chat_id = ? AND message_id = (
             SELECT MAX(id) FROM messages WHERE chat_id = ? AND role = 'assistant'
           )
           ORDER BY rowid`,
        )
        .all(chatId, chatId) as unknown as AdaptationRow[]
      return rows.map(toNote)
    },
    forChat: (chatId) => {
      const rows = db
        .prepare(
          'SELECT * FROM adaptations WHERE chat_id = ? AND message_id IS NOT NULL ORDER BY rowid',
        )
        .all(chatId) as unknown as AdaptationRow[]
      const byMessage = new Map<number, AdaptationNote[]>()
      for (const row of rows) {
        const id = row.message_id!
        byMessage.set(id, [...(byMessage.get(id) ?? []), toNote(row)])
      }
      return byMessage
    },
    undo: (chatId, noteId) => {
      const row = readRow(chatId, noteId)
      if (row === undefined) return undefined
      if (row.undone_at === null) {
        const scope: Scope = { kind: row.scope_kind, id: row.scope_id }
        if (!policy.lock(scope, row.dial, row.tag, row.from_level)) return undefined
        db.prepare('UPDATE adaptations SET undone_at = ? WHERE id = ?').run(Date.now(), noteId)
      }
      return toNote(readRow(chatId, noteId)!)
    },
  }
}

function policyAdaptation(policy: TeachingPolicyStore): AdaptationPolicy {
  return {
    position: (scope, dial, tag) => {
      const resolved = policy.resolve(scope, dial, tag)
      return { level: resolved.level, locked: resolved.locked }
    },
    adapted: (scope, dial, tag) => {
      const value = policy.current(scope).body.tags[tag]?.[dial]?.adapted
      return value === undefined ? undefined : { level: value.level, citedIds: [...value.citedIds] }
    },
    writeAdapted: (scope, dial, tag, value, trigger) => {
      const body = structuredClone(policy.current(scope).body)
      const set: DialSet = (body.tags[tag] ??= {})
      const layers = { ...set[dial] }
      if (value === undefined) delete layers.adapted
      else layers.adapted = { level: value.level, citedIds: [...value.citedIds] }
      set[dial] = layers
      return policy.write(scope, body, { trigger }).ok
    },
    lock: (scope, dial, tag, level) => policy.setOverride(scope, { dial, level, tag }).ok,
  }
}

interface StabilitySignals {
  adaptations: number
  undone: number
  correctionReverts: number
  undoRate: number
  correctionRevertRate: number
  reversalsByTag: Record<string, number>
}

const ADAPTIVE_DIALS: readonly AdaptiveDial[] = ['guidance', 'hint_start']

function automaticLevel(body: PolicyBody, dial: AdaptiveDial, tag: string): AnyDialLevel {
  const tagLayers = body.tags[tag]?.[dial]
  const scopeLayers = body.scope[dial]
  return (
    tagLayers?.adapted?.level ??
    tagLayers?.generated?.level ??
    scopeLayers?.adapted?.level ??
    scopeLayers?.generated?.level ??
    TEACHING_DIALS[dial].defaultLevel
  )
}

function supportIndex(dial: AdaptiveDial, level: AnyDialLevel): number {
  return (TEACHING_DIALS[dial].levels as readonly AnyDialLevel[]).indexOf(level)
}

function stabilitySignals(snapshots: readonly PolicySnapshot[]): StabilitySignals {
  let adaptations = 0
  let undone = 0
  let correctionReverts = 0
  const reversalsByTag: Record<string, number> = {}
  const lastDirection = new Map<string, number>()
  const lastFrom = new Map<string, string>()
  for (let index = 1; index < snapshots.length; index += 1) {
    const before = snapshots[index - 1]!
    const after = snapshots[index]!
    const tags = new Set([...Object.keys(before.body.tags), ...Object.keys(after.body.tags)])
    for (const tag of tags) {
      for (const dial of ADAPTIVE_DIALS) {
        const key = `${tag}\u0000${dial}`
        const was = before.body.tags[tag]?.[dial]
        const now = after.body.tags[tag]?.[dial]
        if (after.trigger === 'adapted' && was?.adapted?.level !== now?.adapted?.level) {
          const from = automaticLevel(before.body, dial, tag)
          const to = automaticLevel(after.body, dial, tag)
          const direction = Math.sign(supportIndex(dial, to) - supportIndex(dial, from))
          adaptations += 1
          reversalsByTag[tag] ??= 0
          const previous = lastDirection.get(tag)
          if (previous !== undefined && previous !== direction) reversalsByTag[tag] += 1
          lastDirection.set(tag, direction)
          lastFrom.set(key, from)
        }
        if (after.trigger === 'correction' && was?.adapted?.level !== now?.adapted?.level) {
          correctionReverts += 1
        }
        if (
          after.trigger === 'override' &&
          was?.learner === undefined &&
          now?.learner !== undefined &&
          lastFrom.get(key) === now.learner.level
        ) {
          undone += 1
          lastFrom.delete(key)
        }
      }
    }
  }
  return {
    adaptations,
    undone,
    correctionReverts,
    undoRate: adaptations === 0 ? 0 : undone / adaptations,
    correctionRevertRate: adaptations === 0 ? 0 : correctionReverts / adaptations,
    reversalsByTag,
  }
}

export { createAdaptationStore, migrateAdaptation, policyAdaptation, stabilitySignals }
export type {
  AdaptationPolicy,
  AdaptationStore,
  AdaptedValue,
  AdaptiveDial,
  DialPosition,
  StabilitySignals,
}
