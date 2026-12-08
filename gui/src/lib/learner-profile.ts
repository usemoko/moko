import { LearnerProfile, ProfileEntry } from '@moko/agent-contract/learner-profile'
import type { ProfileDialLink, ProfileStatedCategory } from '@moko/agent-contract/learner-profile'

import { agentClient, readChecked, sidecarError } from './agent-client'

interface StatedEntryDraft {
  text: string
  category: ProfileStatedCategory
  dialLink?: ProfileDialLink
}

interface ProfileEntryPatch {
  text?: string
  category?: ProfileStatedCategory
  dialLink?: ProfileDialLink | null
}

async function expectOk(
  request: Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>,
) {
  const response = await request
  if (!response.ok) throw await sidecarError(response)
}

function getProfile(): Promise<LearnerProfile> {
  return readChecked(agentClient.profile.$get(), LearnerProfile)
}

function setProfilePaused(paused: boolean): Promise<LearnerProfile> {
  return readChecked(agentClient.profile.$patch({ json: { paused } }), LearnerProfile)
}

function addProfileEntry(draft: StatedEntryDraft): Promise<ProfileEntry> {
  return readChecked(agentClient.profile.entries.$post({ json: draft }), ProfileEntry)
}

function updateProfileEntry(entryId: string, patch: ProfileEntryPatch): Promise<ProfileEntry> {
  return readChecked(
    agentClient.profile.entries[':entryId'].$patch({ param: { entryId }, json: patch }),
    ProfileEntry,
  )
}

async function deleteProfileEntry(entryId: string): Promise<void> {
  await expectOk(agentClient.profile.entries[':entryId'].$delete({ param: { entryId } }))
}

async function reconfirmProfileEntry(entryId: string): Promise<void> {
  await expectOk(agentClient.profile.entries[':entryId'].confirm.$post({ param: { entryId } }))
}

async function dismissProfileEntry(entryId: string): Promise<void> {
  await expectOk(agentClient.profile.entries[':entryId'].dismiss.$post({ param: { entryId } }))
}

async function unmergeProfileEntry(entryId: string): Promise<void> {
  await expectOk(agentClient.profile.entries[':entryId'].unmerge.$post({ param: { entryId } }))
}

export {
  addProfileEntry,
  deleteProfileEntry,
  dismissProfileEntry,
  getProfile,
  reconfirmProfileEntry,
  setProfilePaused,
  unmergeProfileEntry,
  updateProfileEntry,
}
export type { ProfileEntryPatch, StatedEntryDraft }
