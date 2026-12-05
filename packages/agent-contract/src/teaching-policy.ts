import { type } from 'arktype'

import { EpochMs, NonBlankString, PolicyScopeKind } from './index.js'
import { TeachingDialId, TeachingDialLevel } from './teaching-dials.js'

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
  level: TeachingDialLevel,
  source: PolicyValueSource,
  citedIds: 'string[]',
  locked: 'boolean',
})
type PolicyTagValue = typeof PolicyTagValue.infer

const PolicyDial = type({
  '+': 'reject',
  dial: TeachingDialId,
  levels: TeachingDialLevel.array(),
  learnerOnlyLevels: TeachingDialLevel.array(),
  defaultLevel: TeachingDialLevel,
  level: TeachingDialLevel,
  source: PolicyValueSource,
  citedIds: 'string[]',
  locked: 'boolean',
  override: TeachingDialLevel.or('null'),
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
  from: TeachingDialLevel.or('null'),
  to: TeachingDialLevel.or('null'),
  citedIds: 'string[]',
})
type PolicyChange = typeof PolicyChange.infer

const PolicyGenerationReason = type({
  '+': 'reject',
  dial: TeachingDialId,
  tag: 'string > 0 | null',
  level: TeachingDialLevel,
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
  level: TeachingDialLevel,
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
  kept: TeachingDialLevel,
  dropped: TeachingDialLevel,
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
