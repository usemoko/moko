import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import type { PolicyScopeKind } from '@moko/agent-contract'
import type {
  PolicyChange,
  PolicyDial,
  PolicyLayerSource,
  PolicyTagValue,
  PolicyTrigger,
  PolicyValueSource,
  TagMergeConflict,
  TeachingPolicyView,
} from '@moko/agent-contract/teaching-policy'

import { DEFAULT_DIAL_LEVELS, DIAL_ORDER, isDialLevel, TEACHING_DIALS } from './policy-renderer.js'
import type { AnyDialLevel, DialLevels, TeachingDial } from './policy-renderer.js'
import { TUTOR_CONSTITUTION_VERSION } from './tutor-constitution.js'

const POLICY_SCHEMA_VERSION = 'policy-v1'
const LAYER_SOURCES: readonly PolicyLayerSource[] = ['generated', 'adapted', 'learner']
const TRIGGERS: readonly PolicyTrigger[] = [
  'created',
  'generated',
  'adapted',
  'correction',
  'override',
  'tag_merge',
]

interface PolicyScope {
  kind: PolicyScopeKind
  id: string
}

interface PolicyValue {
  level: AnyDialLevel
  citedIds: string[]
}

type DialLayers = Partial<Record<PolicyLayerSource, PolicyValue>>
type DialSet = Partial<Record<TeachingDial, DialLayers>>

interface PolicyBody {
  scope: DialSet
  tags: Record<string, DialSet>
}

interface PolicyStamp {
  trigger: PolicyTrigger
  model?: string
  analysis?: string
}

interface PolicySnapshot {
  id: string
  scope: PolicyScope
  createdAt: number
  trigger: PolicyTrigger
  constitutionVersion: string
  schemaVersion: string
  model: string | null
  analysis: string | null
  body: PolicyBody
}

interface ResolvedValue {
  level: AnyDialLevel
  source: PolicyValueSource
  citedIds: string[]
  locked: boolean
}

interface TurnPolicy {
  snapshotId: string
  levels: DialLevels
  tagLevels: Record<string, Partial<DialLevels>>
}

type StatedDialLink = (dial: TeachingDial) => { level: AnyDialLevel; entryId: string } | undefined

type WriteResult = { ok: true; snapshot: PolicySnapshot } | { ok: false; error: string }

type TagChange =
  | { ok: true; snapshot: PolicySnapshot; conflicts: TagMergeConflict[] }
  | { ok: false; error: string; status: 404 | 409 }

interface ScopeTags {
  list: (scope: PolicyScope) => string[]
  normalize: (raw: string) => string | undefined
  rename: (scope: PolicyScope, from: string, to: string) => void
  merge: (scope: PolicyScope, from: string, into: string) => void
}

interface TeachingPolicyOptions {
  statedDialLink?: StatedDialLink
  citationExists?: (id: string) => boolean
  tags?: ScopeTags
}

interface TeachingPolicyStore {
  scopeForChat: (chatId: string) => PolicyScope | undefined
  hasScope: (scope: PolicyScope) => boolean
  current: (scope: PolicyScope) => PolicySnapshot
  history: (scope: PolicyScope) => PolicySnapshot[]
  resolve: (scope: PolicyScope, dial: TeachingDial, tag?: string) => ResolvedValue
  forTurn: (scope: PolicyScope, activeTags?: readonly string[]) => TurnPolicy
  view: (scope: PolicyScope) => TeachingPolicyView
  write: (scope: PolicyScope, body: PolicyBody, stamp: PolicyStamp) => WriteResult
  setOverride: (
    scope: PolicyScope,
    override: { dial: string; level: string; tag?: string },
  ) => WriteResult
  removeOverride: (scope: PolicyScope, override: { dial: string; tag?: string }) => WriteResult
  learnerLevel: (scope: PolicyScope, dial: TeachingDial, tag?: string) => AnyDialLevel | null
  tags: (scope: PolicyScope) => string[]
  normalizeTag: (raw: string | undefined) => string | undefined
  renameTag: (scope: PolicyScope, from: string, to: string) => TagChange
  mergeTags: (scope: PolicyScope, from: string, into: string) => TagChange
}

interface SnapshotRow {
  id: string
  project_id: string | null
  chat_id: string | null
  created_at: number
  trigger: PolicyTrigger
  constitution_version: string
  schema_version: string
  model: string | null
  analysis: string | null
  body: string
}

function migrateTeachingPolicy(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE policy_snapshots (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
      chat_id TEXT REFERENCES chats(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      trigger TEXT NOT NULL CHECK (trigger IN ('created', 'generated', 'adapted', 'correction', 'override', 'tag_merge')),
      constitution_version TEXT NOT NULL,
      schema_version TEXT NOT NULL,
      model TEXT,
      analysis TEXT,
      body TEXT NOT NULL,
      CHECK ((project_id IS NULL) <> (chat_id IS NULL))
    );
    CREATE INDEX policy_snapshots_project ON policy_snapshots(project_id);
    CREATE INDEX policy_snapshots_chat ON policy_snapshots(chat_id);

    CREATE TABLE teaching_notes (
      id TEXT PRIMARY KEY NOT NULL,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      undone_at INTEGER
    );
    CREATE INDEX teaching_notes_chat ON teaching_notes(chat_id, message_id);
  `)
}

function isDial(value: string): value is TeachingDial {
  return Object.hasOwn(TEACHING_DIALS, value)
}

function dialSpec(dial: TeachingDial): {
  levels: readonly AnyDialLevel[]
  learnerOnly: readonly AnyDialLevel[]
  defaultLevel: AnyDialLevel
} {
  return TEACHING_DIALS[dial]
}

function emptyBody(): PolicyBody {
  return { scope: {}, tags: {} }
}

function cloneBody(body: PolicyBody): PolicyBody {
  return JSON.parse(JSON.stringify(body)) as PolicyBody
}

function pruneBody(body: PolicyBody): PolicyBody {
  const pruneSet = (set: DialSet): DialSet => {
    const out: DialSet = {}
    for (const dial of DIAL_ORDER) {
      const layers = set[dial]
      if (layers !== undefined && Object.keys(layers).length > 0) out[dial] = layers
    }
    return out
  }
  const tags: Record<string, DialSet> = {}
  for (const [tag, set] of Object.entries(body.tags)) {
    const pruned = pruneSet(set)
    if (Object.keys(pruned).length > 0) tags[tag] = pruned
  }
  return { scope: pruneSet(body.scope), tags }
}

function scopeColumn(scope: PolicyScope): 'project_id' | 'chat_id' {
  return scope.kind === 'project' ? 'project_id' : 'chat_id'
}

function toSnapshot(row: SnapshotRow): PolicySnapshot {
  return {
    id: row.id,
    scope:
      row.project_id !== null
        ? { kind: 'project', id: row.project_id }
        : { kind: 'chat', id: row.chat_id! },
    createdAt: row.created_at,
    trigger: row.trigger,
    constitutionVersion: row.constitution_version,
    schemaVersion: row.schema_version,
    model: row.model,
    analysis: row.analysis,
    body: JSON.parse(row.body) as PolicyBody,
  }
}

function validateSet(
  set: unknown,
  citationExists: (id: string) => boolean,
  where: string,
): string | undefined {
  if (set === null || typeof set !== 'object' || Array.isArray(set)) {
    return `${where} must be an object`
  }
  for (const [dial, layers] of Object.entries(set)) {
    if (!isDial(dial)) return `${where}: unknown dial ${dial}`
    if (layers === null || typeof layers !== 'object' || Array.isArray(layers)) {
      return `${where}.${dial} must be an object`
    }
    for (const [source, value] of Object.entries(layers as Record<string, unknown>)) {
      if (!(LAYER_SOURCES as readonly string[]).includes(source)) {
        return `${where}.${dial}: unknown source ${source}`
      }
      const candidate = value as Partial<PolicyValue> | null
      if (
        candidate === null ||
        typeof candidate !== 'object' ||
        typeof candidate.level !== 'string' ||
        !Array.isArray(candidate.citedIds) ||
        candidate.citedIds.some((id) => typeof id !== 'string')
      ) {
        return `${where}.${dial}.${source} is malformed`
      }
      if (!isDialLevel(dial, candidate.level)) {
        return `${where}.${dial}: unknown level ${candidate.level}`
      }
      if (source !== 'learner' && dialSpec(dial).learnerOnly.includes(candidate.level)) {
        return `${where}.${dial}: ${candidate.level} can only be chosen by the learner`
      }
      if (source === 'generated' || source === 'adapted') {
        if (candidate.citedIds.length === 0) {
          return `${where}.${dial}.${source} must cite evidence`
        }
        const missing = candidate.citedIds.find((id) => !citationExists(id))
        if (missing !== undefined) return `${where}.${dial}.${source}: unknown cited id ${missing}`
      }
    }
  }
  return undefined
}

function validatePolicy(
  body: PolicyBody,
  stamp: PolicyStamp,
  tags: readonly string[],
  citationExists: (id: string) => boolean,
): string | undefined {
  if (!(TRIGGERS as readonly string[]).includes(stamp.trigger)) {
    return `unknown trigger ${String(stamp.trigger)}`
  }
  if (stamp.trigger === 'generated' && (stamp.model ?? '').trim() === '') {
    return 'a generated snapshot must name its model'
  }
  if (body === null || typeof body !== 'object') return 'policy body must be an object'
  const scopeError = validateSet(body.scope, citationExists, 'scope')
  if (scopeError !== undefined) return scopeError
  if (body.tags === null || typeof body.tags !== 'object' || Array.isArray(body.tags)) {
    return 'tags must be an object'
  }
  for (const [tag, set] of Object.entries(body.tags)) {
    if (!tags.includes(tag)) return `tag ${tag} is not in this scope's tag list`
    const error = validateSet(set, citationExists, `tags.${tag}`)
    if (error !== undefined) return error
  }
  return undefined
}

function sameValue(a: PolicyValue | undefined, b: PolicyValue | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  return a.level === b.level && a.citedIds.join('\0') === b.citedIds.join('\0')
}

function diffSnapshots(previous: PolicySnapshot, next: PolicySnapshot): PolicyChange[] {
  const changes: PolicyChange[] = []
  const targets: (string | null)[] = [
    null,
    ...new Set([...Object.keys(previous.body.tags), ...Object.keys(next.body.tags)]),
  ]
  for (const tag of targets) {
    const before = tag === null ? previous.body.scope : (previous.body.tags[tag] ?? {})
    const after = tag === null ? next.body.scope : (next.body.tags[tag] ?? {})
    for (const dial of DIAL_ORDER) {
      for (const source of LAYER_SOURCES) {
        const from = before[dial]?.[source]
        const to = after[dial]?.[source]
        if (sameValue(from, to)) continue
        changes.push({
          snapshotId: next.id,
          at: next.createdAt,
          trigger: next.trigger,
          dial,
          tag,
          source,
          from: from?.level ?? null,
          to: to?.level ?? null,
          citedIds: [...(to ?? from)!.citedIds],
        })
      }
    }
  }
  return changes
}

function createTeachingPolicy(
  db: DatabaseSync,
  options: TeachingPolicyOptions = {},
): TeachingPolicyStore {
  const statedDialLink: StatedDialLink = (dial) => options.statedDialLink?.(dial)
  const attemptExists = db.prepare('SELECT 1 FROM practice_attempts WHERE id = ?')
  const citationExists = (id: string): boolean =>
    attemptExists.get(id) !== undefined || options.citationExists?.(id) === true

  const latest = (scope: PolicyScope): PolicySnapshot | undefined => {
    const row = db
      .prepare(
        `SELECT * FROM policy_snapshots WHERE ${scopeColumn(scope)} = ? ORDER BY rowid DESC LIMIT 1`,
      )
      .get(scope.id) as SnapshotRow | undefined
    return row === undefined ? undefined : toSnapshot(row)
  }

  const insert = (scope: PolicyScope, body: PolicyBody, stamp: PolicyStamp): PolicySnapshot => {
    const snapshot: PolicySnapshot = {
      id: randomUUID(),
      scope,
      createdAt: Date.now(),
      trigger: stamp.trigger,
      constitutionVersion: TUTOR_CONSTITUTION_VERSION,
      schemaVersion: POLICY_SCHEMA_VERSION,
      model: stamp.model ?? null,
      analysis: stamp.analysis ?? null,
      body: pruneBody(body),
    }
    db.prepare(
      `INSERT INTO policy_snapshots
         (id, project_id, chat_id, created_at, trigger, constitution_version, schema_version, model, analysis, body)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      snapshot.id,
      scope.kind === 'project' ? scope.id : null,
      scope.kind === 'chat' ? scope.id : null,
      snapshot.createdAt,
      snapshot.trigger,
      snapshot.constitutionVersion,
      snapshot.schemaVersion,
      snapshot.model,
      snapshot.analysis,
      JSON.stringify(snapshot.body),
    )
    return snapshot
  }

  const current = (scope: PolicyScope): PolicySnapshot =>
    latest(scope) ?? insert(scope, emptyBody(), { trigger: 'created' })

  const tags = (scope: PolicyScope): string[] => options.tags?.list(scope) ?? []
  const normalizeTag = (raw: string | undefined): string | undefined =>
    raw === undefined ? undefined : (options.tags?.normalize(raw) ?? raw)

  const write = (scope: PolicyScope, body: PolicyBody, stamp: PolicyStamp): WriteResult => {
    const error = validatePolicy(body, stamp, tags(scope), citationExists)
    if (error !== undefined) return { ok: false, error }
    current(scope)
    return { ok: true, snapshot: insert(scope, cloneBody(body), stamp) }
  }

  const resolveIn = (body: PolicyBody, dial: TeachingDial, tag?: string): ResolvedValue => {
    const tagLayers = tag === undefined ? undefined : body.tags[tag]?.[dial]
    const scopeLayers = body.scope[dial]
    const learner = tagLayers?.learner ?? scopeLayers?.learner
    if (learner !== undefined) {
      return { level: learner.level, source: 'learner', citedIds: learner.citedIds, locked: true }
    }
    const stated = statedDialLink(dial)
    if (stated !== undefined && isDialLevel(dial, stated.level)) {
      return { level: stated.level, source: 'profile', citedIds: [stated.entryId], locked: true }
    }
    for (const source of ['adapted', 'generated'] as const) {
      const value = tagLayers?.[source] ?? scopeLayers?.[source]
      if (value !== undefined) {
        return { level: value.level, source, citedIds: value.citedIds, locked: false }
      }
    }
    return { level: dialSpec(dial).defaultLevel, source: 'default', citedIds: [], locked: false }
  }

  const resolve = (scope: PolicyScope, dial: TeachingDial, tag?: string): ResolvedValue =>
    resolveIn(current(scope).body, dial, tag)

  const forTurn = (scope: PolicyScope, activeTags: readonly string[] = []): TurnPolicy => {
    const snapshot = current(scope)
    const levels: Record<TeachingDial, AnyDialLevel> = { ...DEFAULT_DIAL_LEVELS }
    for (const dial of DIAL_ORDER) levels[dial] = resolveIn(snapshot.body, dial).level
    const tagLevels: Record<string, Partial<DialLevels>> = {}
    for (const tag of activeTags) {
      const differing: Partial<Record<TeachingDial, AnyDialLevel>> = {}
      for (const dial of DIAL_ORDER) {
        const level = resolveIn(snapshot.body, dial, tag).level
        if (level !== levels[dial]) differing[dial] = level
      }
      if (Object.keys(differing).length > 0) tagLevels[tag] = differing as Partial<DialLevels>
    }
    return { snapshotId: snapshot.id, levels: levels as DialLevels, tagLevels }
  }

  const history = (scope: PolicyScope): PolicySnapshot[] => {
    current(scope)
    const rows = db
      .prepare(`SELECT * FROM policy_snapshots WHERE ${scopeColumn(scope)} = ? ORDER BY rowid ASC`)
      .all(scope.id) as unknown as SnapshotRow[]
    return rows.map(toSnapshot)
  }

  const view = (scope: PolicyScope): TeachingPolicyView => {
    const snapshots = history(scope)
    const snapshot = snapshots.at(-1)!
    const changes: PolicyChange[] = []
    for (let index = snapshots.length - 1; index > 0; index -= 1) {
      changes.push(...diffSnapshots(snapshots[index - 1]!, snapshots[index]!))
    }
    const dials: PolicyDial[] = DIAL_ORDER.map((dial) => {
      const spec = dialSpec(dial)
      const resolved = resolveIn(snapshot.body, dial)
      const tagValues: PolicyTagValue[] = Object.entries(snapshot.body.tags)
        .filter(([, set]) => set[dial] !== undefined)
        .map(([tag]) => ({ tag, ...resolveIn(snapshot.body, dial, tag) }))
        .map(({ tag, level, source, citedIds, locked }) => ({
          tag,
          level,
          source,
          citedIds: [...citedIds],
          locked,
        }))
      return {
        dial,
        levels: [...spec.levels],
        learnerOnlyLevels: [...spec.learnerOnly],
        defaultLevel: spec.defaultLevel,
        level: resolved.level,
        source: resolved.source,
        citedIds: [...resolved.citedIds],
        locked: resolved.locked,
        override: snapshot.body.scope[dial]?.learner?.level ?? null,
        tags: tagValues,
      }
    })
    return {
      scope: { ...scope },
      snapshotId: snapshot.id,
      schemaVersion: snapshot.schemaVersion,
      tags: tags(scope),
      dials,
      changes,
    }
  }

  const learnerLevel = (
    scope: PolicyScope,
    dial: TeachingDial,
    rawTag?: string,
  ): AnyDialLevel | null => {
    const body = current(scope).body
    const tag = normalizeTag(rawTag)
    const set = tag === undefined ? body.scope : body.tags[tag]
    return set?.[dial]?.learner?.level ?? null
  }

  const setOverride = (
    scope: PolicyScope,
    override: { dial: string; level: string; tag?: string },
  ): WriteResult => {
    if (!isDial(override.dial)) return { ok: false, error: `unknown dial ${override.dial}` }
    const { dial, level } = override
    if (!isDialLevel(dial, level)) return { ok: false, error: `${dial}: unknown level ${level}` }
    const tag = normalizeTag(override.tag)
    const body = cloneBody(current(scope).body)
    const set = tag === undefined ? body.scope : (body.tags[tag] ??= {} as DialSet)
    set[dial] = { ...set[dial], learner: { level, citedIds: [] } }
    return write(scope, body, { trigger: 'override' })
  }

  const removeOverride = (
    scope: PolicyScope,
    override: { dial: string; tag?: string },
  ): WriteResult => {
    if (!isDial(override.dial)) return { ok: false, error: `unknown dial ${override.dial}` }
    const snapshot = current(scope)
    const body = cloneBody(snapshot.body)
    const tag = normalizeTag(override.tag)
    const set = tag === undefined ? body.scope : body.tags[tag]
    const layers = set?.[override.dial]
    if (layers?.learner === undefined) return { ok: true, snapshot }
    delete layers.learner
    return write(scope, body, { trigger: 'override' })
  }

  const inSavepoint = <T>(fn: () => T): T => {
    db.exec('SAVEPOINT tag_change')
    try {
      const result = fn()
      db.exec('RELEASE tag_change')
      return result
    } catch (error) {
      db.exec('ROLLBACK TO tag_change')
      db.exec('RELEASE tag_change')
      throw error
    }
  }

  const renameTag = (scope: PolicyScope, from: string, rawTo: string): TagChange => {
    const to = options.tags?.normalize(rawTo)
    if (to === undefined) return { ok: false, error: 'invalid tag name', status: 409 }
    const list = tags(scope)
    if (!list.includes(from)) return { ok: false, error: `unknown tag ${from}`, status: 404 }
    if (from === to || list.includes(to)) {
      return { ok: false, error: `tag ${to} already exists; merge instead`, status: 409 }
    }
    const body = cloneBody(current(scope).body)
    const moved = body.tags[from]
    delete body.tags[from]
    if (moved !== undefined) body.tags[to] = moved
    return inSavepoint(() => {
      options.tags?.rename(scope, from, to)
      const result = write(scope, body, { trigger: 'tag_merge' })
      if (!result.ok) throw new Error(result.error)
      return { ok: true, snapshot: result.snapshot, conflicts: [] }
    })
  }

  const mergeTags = (scope: PolicyScope, from: string, into: string): TagChange => {
    const list = tags(scope)
    const missing = [from, into].find((tag) => !list.includes(tag))
    if (missing !== undefined) return { ok: false, error: `unknown tag ${missing}`, status: 404 }
    if (from === into) return { ok: false, error: 'cannot merge a tag into itself', status: 409 }
    const body = cloneBody(current(scope).body)
    const source = body.tags[from] ?? {}
    const target = body.tags[into] ?? {}
    const merged: DialSet = {}
    const conflicts: TagMergeConflict[] = []
    for (const dial of DIAL_ORDER) {
      const kept = target[dial]?.learner
      const dropped = source[dial]?.learner
      if (kept !== undefined && dropped !== undefined && kept.level !== dropped.level) {
        conflicts.push({ dial, kept: kept.level, dropped: dropped.level })
      }
      const learner = kept ?? dropped
      if (learner !== undefined) merged[dial] = { learner }
    }
    delete body.tags[from]
    body.tags[into] = merged
    return inSavepoint(() => {
      options.tags?.merge(scope, from, into)
      const result = write(scope, body, { trigger: 'tag_merge' })
      if (!result.ok) throw new Error(result.error)
      return { ok: true, snapshot: result.snapshot, conflicts }
    })
  }

  return {
    scopeForChat: (chatId) => {
      const row = db.prepare('SELECT project_id FROM chats WHERE id = ?').get(chatId) as
        | { project_id: string | null }
        | undefined
      if (row === undefined) return undefined
      return row.project_id === null
        ? { kind: 'chat', id: chatId }
        : { kind: 'project', id: row.project_id }
    },
    hasScope: (scope) =>
      db
        .prepare(`SELECT 1 FROM ${scope.kind === 'project' ? 'projects' : 'chats'} WHERE id = ?`)
        .get(scope.id) !== undefined,
    current,
    history,
    resolve,
    forTurn,
    view,
    write,
    setOverride,
    removeOverride,
    learnerLevel,
    tags,
    normalizeTag,
    renameTag,
    mergeTags,
  }
}

export { POLICY_SCHEMA_VERSION, createTeachingPolicy, isDial, migrateTeachingPolicy }
export type {
  DialLayers,
  DialSet,
  PolicyBody,
  PolicyScope,
  PolicySnapshot,
  PolicyStamp,
  PolicyValue,
  ResolvedValue,
  ScopeTags,
  StatedDialLink,
  TagChange,
  TeachingPolicyOptions,
  TeachingPolicyStore,
  TurnPolicy,
  WriteResult,
}
