import { type } from 'arktype'

import { lazy } from './lazy.js'
import { TeachingDialSetting } from './teaching-dials.js'

const PROFILE_ENTRY_MAX_LENGTH = 90
const PROFILE_STATED_CAP = 12
const PROFILE_OBSERVED_CAP = 8

const ProfileEntryText = lazy(() =>
  type('string').narrow(
    (value, ctx) =>
      (value.trim().length > 0 && value.trim().length <= PROFILE_ENTRY_MAX_LENGTH) ||
      ctx.reject({
        expected: `a non-blank string of at most ${PROFILE_ENTRY_MAX_LENGTH} characters`,
        actual: value,
      }),
  ),
)

const ProfileEntryId = lazy(() => type(/^[a-z0-9]{6,32}$/u))
type ProfileEntryId = typeof ProfileEntryId.infer

const ProfileDialLink = TeachingDialSetting
type ProfileDialLink = typeof ProfileDialLink.infer

const PROFILE_STATED_CATEGORIES = ['background', 'preference', 'interest'] as const
const ProfileStatedCategory = lazy(() => type.enumerated(...PROFILE_STATED_CATEGORIES))
type ProfileStatedCategory = typeof ProfileStatedCategory.infer

const ProfileEvidence = lazy(() =>
  type({
    '+': 'reject',
    kind: "'message'",
    chatId: 'string',
    chatTitle: 'string',
    excerpt: 'string',
  }).or({
    '+': 'reject',
    kind: "'attempt'",
    attemptId: 'string',
    chatId: 'string',
    chatTitle: 'string',
    excerpt: 'string',
  }),
)
type ProfileEvidence = typeof ProfileEvidence.infer

const ProfileEntryKind = lazy(() => type("'stated' | 'observed'"))
type ProfileEntryKind = typeof ProfileEntryKind.infer

const ProfileEntryState = lazy(() => type("'active' | 'tentative' | 'stale'"))
type ProfileEntryState = typeof ProfileEntryState.infer

const ProfileMergeSource = lazy(() =>
  type({
    '+': 'reject',
    id: ProfileEntryId,
    kind: ProfileEntryKind,
    text: 'string',
  }),
)
type ProfileMergeSource = typeof ProfileMergeSource.infer

const ProfileEntry = lazy(() =>
  type({
    '+': 'reject',
    id: ProfileEntryId,
    kind: ProfileEntryKind,
    text: 'string',
    state: ProfileEntryState,
    'confidence?': "'tentative' | 'supported'",
    'category?': ProfileStatedCategory,
    'dialLink?': ProfileDialLink,
    evidence: ProfileEvidence.array(),
    'mergedFrom?': ProfileMergeSource.array(),
    createdAt: 'number.integer >= 0',
    freshAt: 'number.integer >= 0',
  }),
)
type ProfileEntry = typeof ProfileEntry.infer

const LearnerProfile = lazy(() =>
  type({
    '+': 'reject',
    paused: 'boolean',
    entries: ProfileEntry.array(),
    statedCap: 'number.integer > 0',
    observedCap: 'number.integer > 0',
    pruneRequired: 'boolean',
  }),
)
type LearnerProfile = typeof LearnerProfile.infer

const ProfileEntryCreate = lazy(() =>
  type({
    '+': 'reject',
    text: ProfileEntryText,
    'category?': ProfileStatedCategory,
    'dialLink?': ProfileDialLink,
  }),
)
type ProfileEntryCreate = typeof ProfileEntryCreate.infer

const ProfileEntryUpdate = lazy(() =>
  type({
    '+': 'reject',
    'text?': ProfileEntryText,
    'category?': ProfileStatedCategory,
    'dialLink?': ProfileDialLink.or(type.null),
  }),
)
type ProfileEntryUpdate = typeof ProfileEntryUpdate.infer

const ProfileSettingsUpdate = lazy(() =>
  type({
    '+': 'reject',
    paused: 'boolean',
  }),
)
type ProfileSettingsUpdate = typeof ProfileSettingsUpdate.infer

const ProfileEntryParams = lazy(() => type({ entryId: ProfileEntryId }))
type ProfileEntryParams = typeof ProfileEntryParams.infer

const ProfileTeachingNote = lazy(() =>
  type({
    '+': 'reject',
    id: 'string.uuid',
    kind: "'profile-entry' | 'profile-evidence' | 'profile-merge'",
    entryId: ProfileEntryId,
    entryKind: ProfileEntryKind,
    text: 'string',
    disclosure: 'boolean',
    undone: 'boolean',
  }),
)
type ProfileTeachingNote = typeof ProfileTeachingNote.infer

export {
  LearnerProfile,
  PROFILE_ENTRY_MAX_LENGTH,
  PROFILE_OBSERVED_CAP,
  PROFILE_STATED_CAP,
  PROFILE_STATED_CATEGORIES,
  ProfileDialLink,
  ProfileEntry,
  ProfileEntryCreate,
  ProfileEntryId,
  ProfileEntryKind,
  ProfileEntryParams,
  ProfileEntryState,
  ProfileEntryUpdate,
  ProfileEvidence,
  ProfileMergeSource,
  ProfileSettingsUpdate,
  ProfileStatedCategory,
  ProfileTeachingNote,
}
