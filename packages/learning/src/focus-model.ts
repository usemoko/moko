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

type ModelOutput = typeof FocusModelOutput.infer
type ModelClaim = typeof FocusModelClaim.infer
type ModelNextStep = typeof FocusModelNextStep.infer

const FORBIDDEN_CLAIM =
  /\bmastery\b|\bpercent(?:age)?\b|\b\d+\s*%|\breview[-\s]?due\b|\bspaced\s+repetition\b|\bpersistent\s+misconception\b|\bmisconception\b/iu

const FORBIDDEN_GRAPH_CLAIM = /\bshown\b/iu

interface ClaimFilterOptions {
  graph?: boolean
}

const SELF_REPORT =
  /\bi\s+(?:think\s+)?(?:i\s+)?(?:understand|get\s+it|got\s+it|see\s+it)\b|\bthat\s+makes\s+sense\b|\bi(?:'m|\s+am)\s+(?:good|clear|fine|set)\b|\bi\s+follow\b/iu

function asModelOutput(raw: unknown): ModelOutput | undefined {
  // oxlint-disable-next-line new-cap -- arktype schema is a callable validator
  const out = FocusModelOutput(raw)
  if (out && typeof out === 'object' && 'claims' in out && Array.isArray(out.claims)) {
    return out
  }
}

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

function isForbiddenClaim(text: string, options: ClaimFilterOptions = {}): boolean {
  return FORBIDDEN_CLAIM.test(text) || (options.graph === true && FORBIDDEN_GRAPH_CLAIM.test(text))
}

function isGraphShownClaim(text: string): boolean {
  return FORBIDDEN_GRAPH_CLAIM.test(text)
}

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

function uniqueAllowedIds(ids: unknown[], allowed: Set<string>): string[] {
  const out: string[] = []
  for (const id of ids) {
    if (typeof id === 'string' && allowed.has(id) && !out.includes(id)) {
      out.push(id)
    }
  }
  return out
}

function claimFromEntry(
  entry: unknown,
  allowedAttempts: Set<string>,
  options: ClaimFilterOptions,
): FocusClaim | undefined {
  const parsed = asModelClaim(entry)
  if (parsed === undefined) {
    return
  }
  const text = labelSelfAssessment(parsed.text)
  if (text.length === 0 || isForbiddenClaim(text, options)) {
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

function filterClaims(
  rawClaims: unknown[],
  allowedAttempts: Set<string>,
  options: ClaimFilterOptions = {},
): FocusClaim[] {
  return rawClaims.flatMap((entry) => {
    const claim = claimFromEntry(entry, allowedAttempts, options)
    return claim === undefined ? [] : [claim]
  })
}

function nextStepMatchingRequired(
  raw: unknown,
  required: FocusNextStepKind,
  options: ClaimFilterOptions,
): FocusNextStep | undefined {
  const parsed = asModelNextStep(raw)
  if (parsed === undefined) {
    return
  }
  const text = parsed.text.trim()
  if (text.length === 0 || isForbiddenClaim(text, options) || parsed.kind !== required) {
    return
  }
  return { kind: required, text }
}

function parseNextStep(
  raw: unknown,
  required: FocusNextStepKind | null,
  options: ClaimFilterOptions = {},
): FocusNextStep | null | undefined {
  if (required === JSON_NULL) {
    return raw === JSON_NULL || raw === undefined ? JSON_NULL : undefined
  }
  if (raw === JSON_NULL || raw === undefined) {
    return
  }
  return nextStepMatchingRequired(raw, required, options)
}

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

function nextStepFromParsed(value: unknown): FocusNextStep | null {
  const parsed = asModelNextStep(value)
  if (parsed === undefined) {
    return JSON_NULL
  }
  const text = parsed.text.trim()
  return text.length === 0 ? JSON_NULL : { kind: parsed.kind, text }
}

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

type ProjectModelOutput = typeof ProjectFocusModelOutput.infer
type ProjectModelClaim = typeof ProjectFocusModelClaim.infer

interface ProjectAttemptEvidence {
  work: ProjectFocusClaim['work']
  reuse?: {
    origin: NonNullable<ProjectFocusClaim['reuseOrigins']>[number]
    directGoal: boolean
  }
}

function asProjectModelOutput(raw: unknown): ProjectModelOutput | undefined {
  // oxlint-disable-next-line new-cap -- arktype schema is a callable validator
  const out = ProjectFocusModelOutput(raw)
  if (out && typeof out === 'object' && 'claims' in out && Array.isArray(out.claims)) {
    return out
  }
}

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

function isProjectWork(work: string): work is ProjectFocusClaim['work'] {
  return work === 'independent' || work === 'assisted'
}

function isProjectRole(role: string): role is ProjectFocusClaim['role'] {
  return role === 'progress' || role === 'groundwork' || role === 'uncertainty'
}

function projectClaimFromEntry(
  entry: unknown,
  attempts: ReadonlyMap<string, ProjectAttemptEvidence>,
  options: ClaimFilterOptions,
): ProjectFocusClaim | undefined {
  const parsed = asProjectModelClaim(entry)
  if (parsed === undefined) {
    return
  }
  const text = labelSelfAssessment(parsed.text)
  if (text.length === 0 || isForbiddenClaim(text, options)) {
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

function filterProjectClaims(
  rawClaims: unknown[],
  attempts: ReadonlyMap<string, ProjectAttemptEvidence>,
  options: ClaimFilterOptions = {},
): ProjectFocusClaim[] {
  return rawClaims.flatMap((entry) => {
    const claim = projectClaimFromEntry(entry, attempts, options)
    return claim === undefined ? [] : [claim]
  })
}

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
  isGraphShownClaim,
  labelSelfAssessment,
  parseModelReplyJson,
  parseNextStep,
  parseStoredClaims,
  parseStoredNextStep,
  SELF_REPORT,
}
export type { ClaimFilterOptions, ProjectAttemptEvidence }
