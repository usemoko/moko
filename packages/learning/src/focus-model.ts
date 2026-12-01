/**
 * Model JSON parse + claim/next-step filtering for Standalone Focus (#90)
 * and Project Focus (#93).
 */
import {
  FocusModelClaim,
  FocusModelNextStep,
  FocusModelOutput,
  ProjectFocusClaim,
  ProjectFocusModelClaim,
  ProjectFocusModelOutput,
} from '@moko/agent-contract/focus'
import type { FocusClaim, FocusNextStep, FocusNextStepKind } from '@moko/agent-contract/focus'

import { isSqlNull, JSON_NULL, stripJsonFence } from './focus-json.js'

/** Inferred model-output shape from the contract schema value. */
type ModelOutput = typeof FocusModelOutput.infer
/** Inferred model-claim shape from the contract schema value. */
type ModelClaim = typeof FocusModelClaim.infer
/** Inferred model next-step shape from the contract schema value. */
type ModelNextStep = typeof FocusModelNextStep.infer

/** Mastery / schedule / misconception language never reaches the learner. */
const FORBIDDEN_CLAIM =
  /\bmastery\b|\bpercent(?:age)?\b|\b\d+\s*%|\breview[-\s]?due\b|\bspaced\s+repetition\b|\bpersistent\s+misconception\b|\bmisconception\b/iu

const SELF_REPORT =
  /\bi\s+(?:think\s+)?(?:i\s+)?(?:understand|get\s+it|got\s+it|see\s+it)\b|\bthat\s+makes\s+sense\b|\bi(?:'m|\s+am)\s+(?:good|clear|fine|set)\b|\bi\s+follow\b/iu

/**
 * @param {unknown} raw - parsed JSON
 * @returns {ModelOutput | undefined} validated model output
 */
function asModelOutput(raw: unknown): ModelOutput | undefined {
  // oxlint-disable-next-line new-cap -- arktype schema is a callable validator
  const out = FocusModelOutput(raw)
  if (out && typeof out === 'object' && 'claims' in out && Array.isArray(out.claims)) {
    return out
  }
}

/**
 * @param {unknown} raw - claim entry
 * @returns {ModelClaim | undefined} validated claim shape
 */
function asModelClaim(raw: unknown): ModelClaim | undefined {
  // oxlint-disable-next-line new-cap -- arktype schema is a callable validator
  const out = FocusModelClaim(raw)
  if (
    out &&
    typeof out === 'object' &&
    'text' in out &&
    'attemptIds' in out &&
    typeof out.text === 'string' &&
    Array.isArray(out.attemptIds)
  ) {
    return out
  }
}

/**
 * @param {unknown} raw - next-step entry
 * @returns {ModelNextStep | undefined} validated next-step shape
 */
function asModelNextStep(raw: unknown): ModelNextStep | undefined {
  // oxlint-disable-next-line new-cap -- arktype schema is a callable validator
  const out = FocusModelNextStep(raw)
  if (
    out &&
    typeof out === 'object' &&
    'kind' in out &&
    'text' in out &&
    typeof out.kind === 'string' &&
    typeof out.text === 'string'
  ) {
    return out
  }
}

/**
 * @param {string} text - claim text
 * @returns {boolean} whether forbidden schedule/mastery language is present
 */
function isForbiddenClaim(text: string): boolean {
  return FORBIDDEN_CLAIM.test(text)
}

/**
 * @param {string} text - claim or message text
 * @returns {string} text, labeled when it is a learner self-report
 */
function labelSelfAssessment(text: string): string {
  const trimmed = text.trim()
  if (!SELF_REPORT.test(trimmed)) {
    return trimmed
  }
  if (/^self-assessment\s*:/iu.test(trimmed)) {
    return trimmed
  }
  return `Self-assessment: ${trimmed}`
}

/**
 * @param {unknown[]} ids - raw attempt id list
 * @param {Set<string>} allowed - allowed ids
 * @returns {string[]} deduped allowed string ids
 */
function uniqueAllowedIds(ids: unknown[], allowed: Set<string>): string[] {
  const out: string[] = []
  for (const id of ids) {
    if (typeof id === 'string' && allowed.has(id) && !out.includes(id)) {
      out.push(id)
    }
  }
  return out
}

/**
 * @param {unknown} entry - one model claim
 * @param {Set<string>} allowedAttempts - allowed attempt ids
 * @returns {FocusClaim | undefined} accepted claim
 */
function claimFromEntry(entry: unknown, allowedAttempts: Set<string>): FocusClaim | undefined {
  const parsed = asModelClaim(entry)
  if (parsed === undefined) {
    return
  }
  const text = labelSelfAssessment(parsed.text)
  if (text.length === 0 || isForbiddenClaim(text)) {
    return
  }
  const attemptIds = uniqueAllowedIds(parsed.attemptIds, allowedAttempts)
  if (attemptIds.length === 0) {
    return
  }
  const claim: FocusClaim = { text, attemptIds }
  if (parsed.uncertain === true) {
    claim.uncertain = true
  }
  return claim
}

/**
 * Keep cited, non-forbidden claims only.
 *
 * @param {unknown[]} rawClaims - model claim list
 * @param {Set<string>} allowedAttempts - attempt ids in this chat
 * @returns {FocusClaim[]} filtered claims
 */
function filterClaims(rawClaims: unknown[], allowedAttempts: Set<string>): FocusClaim[] {
  return rawClaims.flatMap((entry) => {
    const claim = claimFromEntry(entry, allowedAttempts)
    return claim === undefined ? [] : [claim]
  })
}

/**
 * @param {unknown} raw - next-step object
 * @param {FocusNextStepKind} required - required kind
 * @returns {FocusNextStep | undefined} accepted step
 */
function nextStepMatchingRequired(
  raw: unknown,
  required: FocusNextStepKind,
): FocusNextStep | undefined {
  const parsed = asModelNextStep(raw)
  if (parsed === undefined) {
    return
  }
  const text = parsed.text.trim()
  if (text.length === 0 || isForbiddenClaim(text) || parsed.kind !== required) {
    return
  }
  return { kind: required, text }
}

/**
 * Parse model next-step against the locally required kind.
 *
 * @param {unknown} raw - model nextStep field
 * @param {FocusNextStepKind | null} required - required kind or JSON null
 * @returns {FocusNextStep | null | undefined} step, JSON null, or reject
 */
function parseNextStep(
  raw: unknown,
  required: FocusNextStepKind | null,
): FocusNextStep | null | undefined {
  if (required === JSON_NULL) {
    return raw === JSON_NULL || raw === undefined ? JSON_NULL : undefined
  }
  if (raw === JSON_NULL || raw === undefined) {
    return
  }
  return nextStepMatchingRequired(raw, required)
}

/**
 * @param {unknown} entry - stored claim
 * @returns {FocusClaim | undefined} recovered claim
 */
function storedClaimEntry(entry: unknown): FocusClaim | undefined {
  if (!entry || typeof entry !== 'object') {
    return
  }
  const record = entry as { text?: unknown; attemptIds?: unknown; uncertain?: unknown }
  if (typeof record.text !== 'string' || !Array.isArray(record.attemptIds)) {
    return
  }
  const text = record.text.trim()
  const attemptIds = record.attemptIds.filter((id): id is string => typeof id === 'string')
  if (text.length === 0 || attemptIds.length === 0) {
    return
  }
  const claim: FocusClaim = { text, attemptIds }
  if (record.uncertain === true) {
    claim.uncertain = true
  }
  return claim
}

/**
 * @param {string} raw - claims_json column
 * @returns {FocusClaim[]} loosely recovered claims
 */
function parseStoredClaims(raw: string): FocusClaim[] {
  try {
    const value = JSON.parse(raw) as unknown
    if (!Array.isArray(value)) {
      return []
    }
    return value.flatMap((entry) => {
      const claim = storedClaimEntry(entry)
      return claim === undefined ? [] : [claim]
    })
  } catch {
    return []
  }
}

/**
 * @param {unknown} value - parsed next-step JSON
 * @returns {FocusNextStep | null} step or JSON null
 */
function nextStepFromParsed(value: unknown): FocusNextStep | null {
  const parsed = asModelNextStep(value)
  if (parsed === undefined) {
    return JSON_NULL
  }
  const text = parsed.text.trim()
  return text.length === 0 ? JSON_NULL : { kind: parsed.kind, text }
}

/**
 * @param {string | null} raw - next_step_json column
 * @returns {FocusNextStep | null} stored step or JSON null
 */
function parseStoredNextStep(raw: string | null): FocusNextStep | null {
  if (typeof raw !== 'string' || isSqlNull(raw)) {
    return JSON_NULL
  }
  try {
    return nextStepFromParsed(JSON.parse(raw) as unknown)
  } catch {
    return JSON_NULL
  }
}

type ModelReplyResult = { ok: true; value: ModelOutput } | { ok: false; error: string }

/**
 * Parse model reply text into validated Focus model output.
 *
 * @param {string} rawJson - model reply
 * @returns {ModelReplyResult} ok value or safe error string
 */
function parseModelReplyJson(rawJson: string): ModelReplyResult {
  try {
    const model = asModelOutput(JSON.parse(stripJsonFence(rawJson)))
    if (model === undefined) {
      return { ok: false, error: 'Focus model output did not match the expected shape.' }
    }
    return { ok: true, value: model }
  } catch {
    return { ok: false, error: 'Focus model output was not valid JSON.' }
  }
}

/** Inferred project model-output shape from the contract schema value. */
type ProjectModelOutput = typeof ProjectFocusModelOutput.infer
/** Inferred project model-claim shape from the contract schema value. */
type ProjectModelClaim = typeof ProjectFocusModelClaim.infer

interface ProjectAttemptEvidence {
  work: ProjectFocusClaim['work']
  reuse?: {
    origin: NonNullable<ProjectFocusClaim['reuseOrigins']>[number]
    directGoal: boolean
  }
}

/**
 * @param {unknown} raw - project model output
 * @returns {ProjectModelOutput | undefined} validated
 */
function asProjectModelOutput(raw: unknown): ProjectModelOutput | undefined {
  // oxlint-disable-next-line new-cap -- arktype schema is a callable validator
  const out = ProjectFocusModelOutput(raw)
  if (out && typeof out === 'object' && 'claims' in out && Array.isArray(out.claims)) {
    return out
  }
}

/**
 * @param {unknown} raw - one project model claim
 * @returns {ProjectModelClaim | undefined} validated claim shape
 */
function asProjectModelClaim(raw: unknown): ProjectModelClaim | undefined {
  // oxlint-disable-next-line new-cap -- arktype schema is a callable validator
  const out = ProjectFocusModelClaim(raw)
  if (
    out &&
    typeof out === 'object' &&
    'text' in out &&
    'attemptIds' in out &&
    'work' in out &&
    'role' in out &&
    typeof out.text === 'string' &&
    Array.isArray(out.attemptIds) &&
    typeof out.work === 'string' &&
    typeof out.role === 'string'
  ) {
    return out
  }
}

/**
 * @param {string} work - trimmed work label
 * @returns {work is ProjectFocusClaim['work']} whether work is allowed
 */
function isProjectWork(work: string): work is ProjectFocusClaim['work'] {
  return work === 'independent' || work === 'assisted'
}

/**
 * @param {string} role - trimmed role label
 * @returns {role is ProjectFocusClaim['role']} whether role is allowed
 */
function isProjectRole(role: string): role is ProjectFocusClaim['role'] {
  return role === 'progress' || role === 'groundwork' || role === 'uncertainty'
}

/**
 * @param {unknown} entry - one project model claim
 * @param {ReadonlyMap<string, ProjectAttemptEvidence>} attempts - evidence sent to the model
 * @returns {ProjectFocusClaim | undefined} accepted claim
 */
function projectClaimFromEntry(
  entry: unknown,
  attempts: ReadonlyMap<string, ProjectAttemptEvidence>,
): ProjectFocusClaim | undefined {
  const parsed = asProjectModelClaim(entry)
  if (parsed === undefined) {
    return
  }
  const text = labelSelfAssessment(parsed.text)
  if (text.length === 0 || isForbiddenClaim(text)) {
    return
  }
  const work = parsed.work.trim()
  const modelRole = parsed.role.trim()
  if (!isProjectWork(work) || !isProjectRole(modelRole)) {
    return
  }
  let role: ProjectFocusClaim['role'] = modelRole
  const cited = new Set<string>()
  const reuseOrigins: NonNullable<ProjectFocusClaim['reuseOrigins']> = []
  for (const id of parsed.attemptIds) {
    if (typeof id !== 'string') return
    if (cited.has(id)) continue
    const evidence = attempts.get(id)
    if (evidence === undefined || evidence.work !== work) return
    cited.add(id)
    if (evidence.reuse !== undefined) {
      reuseOrigins.push(evidence.reuse.origin)
      if (role === 'progress' && (!evidence.reuse.directGoal || parsed.directlyTestsGoal !== true))
        role = 'groundwork'
    }
  }
  if (cited.size === 0) return
  const claim: ProjectFocusClaim = {
    text,
    attemptIds: [...cited],
    work,
    role,
  }
  if (parsed.uncertain === true || role === 'uncertainty') {
    claim.uncertain = true
  }
  if (reuseOrigins.length > 0) claim.reuseOrigins = reuseOrigins
  return claim
}

/**
 * Keep cited Project Focus claims with work + role.
 *
 * @param {unknown[]} rawClaims - model claims
 * @param {ReadonlyMap<string, ProjectAttemptEvidence>} attempts - evidence sent to the model
 * @returns {ProjectFocusClaim[]} filtered claims
 */
function filterProjectClaims(
  rawClaims: unknown[],
  attempts: ReadonlyMap<string, ProjectAttemptEvidence>,
): ProjectFocusClaim[] {
  return rawClaims.flatMap((entry) => {
    const claim = projectClaimFromEntry(entry, attempts)
    return claim === undefined ? [] : [claim]
  })
}

/**
 * Parse model reply into Project Focus model output.
 *
 * @param {string} rawJson - model text
 * @returns {{ ok: true, value: typeof ProjectFocusModelOutput.infer } | { ok: false, error: string }}
 */
function parseProjectModelReplyJson(rawJson: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(stripJsonFence(rawJson))
  } catch {
    return { ok: false as const, error: 'Focus model output was not valid JSON.' }
  }
  const value = asProjectModelOutput(parsed)
  if (value === undefined) {
    return { ok: false as const, error: 'Focus model output did not match the expected shape.' }
  }
  return { ok: true as const, value }
}

/**
 * @param {string} raw - claims_json
 * @returns {ProjectFocusClaim[]} recovered claims
 */
function parseStoredProjectClaims(raw: string): ProjectFocusClaim[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((entry) => ProjectFocusClaim.allows(entry)) : []
  } catch {
    return []
  }
}

export {
  filterClaims,
  filterProjectClaims,
  parseProjectModelReplyJson,
  parseStoredProjectClaims,
  isForbiddenClaim,
  labelSelfAssessment,
  parseModelReplyJson,
  parseNextStep,
  parseStoredClaims,
  parseStoredNextStep,
  SELF_REPORT,
}
export type { ProjectAttemptEvidence }
