/**
 * Model JSON parse + claim/next-step filtering for Standalone Focus (#90).
 */
import { FocusModelClaim, FocusModelNextStep, FocusModelOutput } from '@moko/agent-contract/focus'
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
  return attemptIds.length === 0 ? undefined : { text, attemptIds }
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
  const record = entry as { text?: unknown; attemptIds?: unknown }
  if (typeof record.text !== 'string' || !Array.isArray(record.attemptIds)) {
    return
  }
  const text = record.text.trim()
  const attemptIds = record.attemptIds.filter((id): id is string => typeof id === 'string')
  return text.length > 0 && attemptIds.length > 0 ? { text, attemptIds } : undefined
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

export {
  filterClaims,
  isForbiddenClaim,
  labelSelfAssessment,
  parseModelReplyJson,
  parseNextStep,
  parseStoredClaims,
  parseStoredNextStep,
  SELF_REPORT,
}
