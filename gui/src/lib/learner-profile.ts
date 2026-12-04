import { LearnerProfile, ProfileEntry } from '@moko/agent-contract/learner-profile'
import type { ProfileDialLink } from '@moko/agent-contract/learner-profile'

import { agentClient, sidecarError } from './agent-client'

async function expectOk(
  request: Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>,
) {
  const response = await request
  if (!response.ok) throw await sidecarError(response)
}

async function getProfile(): Promise<LearnerProfile> {
  const response = await agentClient.profile.$get()
  if (!response.ok) throw await sidecarError(response)
  return LearnerProfile.assert(await response.json())
}

async function setProfilePaused(paused: boolean): Promise<LearnerProfile> {
  const response = await agentClient.profile.$patch({ json: { paused } })
  if (!response.ok) throw await sidecarError(response)
  return LearnerProfile.assert(await response.json())
}

async function addProfileEntry(text: string, dialLink?: ProfileDialLink): Promise<ProfileEntry> {
  const response = await agentClient.profile.entries.$post({
    json: { text, ...(dialLink !== undefined ? { dialLink } : {}) },
  })
  if (!response.ok) throw await sidecarError(response)
  return ProfileEntry.assert(await response.json())
}

async function updateProfileEntry(
  entryId: string,
  patch: { text?: string; dialLink?: ProfileDialLink | null },
): Promise<ProfileEntry> {
  const response = await agentClient.profile.entries[':entryId'].$patch({
    param: { entryId },
    json: patch,
  })
  if (!response.ok) throw await sidecarError(response)
  return ProfileEntry.assert(await response.json())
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

async function undoProfileNote(noteId: string): Promise<void> {
  await expectOk(agentClient.profile.notes[':noteId'].$delete({ param: { noteId } }))
}

export {
  addProfileEntry,
  deleteProfileEntry,
  dismissProfileEntry,
  getProfile,
  reconfirmProfileEntry,
  setProfilePaused,
  undoProfileNote,
  unmergeProfileEntry,
  updateProfileEntry,
}
