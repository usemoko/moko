import { type } from 'arktype'

import { EpochMs, NonBlankString, PolicyScopeKind, TeachingDialId } from './index.js'

const PolicyValueSource = type("'default' | 'generated' | 'adapted' | 'learner' | 'profile'")
type PolicyValueSource = typeof PolicyValueSource.infer

const PolicyLayerSource = type("'generated' | 'adapted' | 'learner'")
type PolicyLayerSource = typeof PolicyLayerSource.infer

const PolicyTrigger = type(
  "'created' | 'generated' | 'adapted' | 'correction' | 'override' | 'tag_merge'",
)
type PolicyTrigger = typeof PolicyTrigger.infer

const PolicyTagValue = type({
  '+': 'reject',
  tag: 'string > 0',
  level: 'string > 0',
  source: PolicyValueSource,
  citedIds: 'string[]',
  locked: 'boolean',
})
type PolicyTagValue = typeof PolicyTagValue.infer

const PolicyDial = type({
  '+': 'reject',
  dial: TeachingDialId,
  levels: 'string[]',
  learnerOnlyLevels: 'string[]',
  defaultLevel: 'string > 0',
  level: 'string > 0',
  source: PolicyValueSource,
  citedIds: 'string[]',
  locked: 'boolean',
  override: 'string > 0 | null',
  tags: PolicyTagValue.array(),
})
type PolicyDial = typeof PolicyDial.infer

const PolicyChange = type({
  '+': 'reject',
  snapshotId: 'string > 0',
  at: EpochMs,
  trigger: PolicyTrigger,
  dial: TeachingDialId,
  tag: 'string > 0 | null',
  source: PolicyLayerSource,
  from: 'string > 0 | null',
  to: 'string > 0 | null',
  citedIds: 'string[]',
})
type PolicyChange = typeof PolicyChange.infer

const PolicyGenerationReason = type({
  '+': 'reject',
  dial: TeachingDialId,
  tag: 'string > 0 | null',
  level: 'string > 0',
  citedIds: 'string[]',
  reason: 'string',
})
type PolicyGenerationReason = typeof PolicyGenerationReason.infer

const PolicyGeneration = type({
  '+': 'reject',
  snapshotId: 'string > 0',
  at: EpochMs,
  trigger: "'reuse' | 'goal' | 'profile'",
  model: 'string > 0',
  analysis: 'string',
  reasons: PolicyGenerationReason.array(),
})
type PolicyGeneration = typeof PolicyGeneration.infer

const TeachingPolicyView = type({
  '+': 'reject',
  scope: { '+': 'reject', kind: PolicyScopeKind, id: 'string > 0' },
  snapshotId: 'string > 0',
  schemaVersion: 'string > 0',
  tags: 'string[]',
  dials: PolicyDial.array(),
  changes: PolicyChange.array(),
  'generation?': PolicyGeneration,
  'generationFailedAt?': EpochMs,
})
type TeachingPolicyView = typeof TeachingPolicyView.infer

const PolicyOverrideBody = type({
  '+': 'reject',
  dial: TeachingDialId,
  level: NonBlankString,
  'tag?': NonBlankString,
})
type PolicyOverrideBody = typeof PolicyOverrideBody.infer

const PolicyOverrideQuery = type({ 'tag?': NonBlankString })
type PolicyOverrideQuery = typeof PolicyOverrideQuery.infer

const TagRenameBody = type({ '+': 'reject', from: NonBlankString, to: NonBlankString })
type TagRenameBody = typeof TagRenameBody.infer

const TagMergeBody = type({ '+': 'reject', from: NonBlankString, into: NonBlankString })
type TagMergeBody = typeof TagMergeBody.infer

const TagMergeConflict = type({
  '+': 'reject',
  dial: TeachingDialId,
  kept: 'string > 0',
  dropped: 'string > 0',
})
type TagMergeConflict = typeof TagMergeConflict.infer

const TagChangeResult = type({
  '+': 'reject',
  policy: TeachingPolicyView,
  conflicts: TagMergeConflict.array(),
})
type TagChangeResult = typeof TagChangeResult.infer

export {
  PolicyChange,
  PolicyDial,
  PolicyGeneration,
  PolicyGenerationReason,
  PolicyLayerSource,
  PolicyOverrideBody,
  PolicyOverrideQuery,
  PolicyTagValue,
  PolicyTrigger,
  PolicyValueSource,
  TagChangeResult,
  TagMergeBody,
  TagMergeConflict,
  TagRenameBody,
  TeachingPolicyView,
}
