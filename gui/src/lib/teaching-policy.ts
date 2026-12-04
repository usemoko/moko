import { TeachingNote } from '@moko/agent-contract'
import type { TeachingDialId } from '@moko/agent-contract'
import { TagChangeResult, TeachingPolicyView } from '@moko/agent-contract/teaching-policy'

import { agentClient, sidecarError } from './agent-client'

async function getTeachingPolicy(chatId: string): Promise<TeachingPolicyView> {
  const response = await agentClient.chats[':chatId'].policy.$get({ param: { chatId } })
  if (!response.ok) throw await sidecarError(response)
  return TeachingPolicyView.assert(await response.json())
}

async function setPolicyOverride(
  chatId: string,
  override: { dial: TeachingDialId; level: string; tag?: string },
): Promise<TeachingPolicyView> {
  const response = await agentClient.chats[':chatId'].policy.overrides.$put({
    param: { chatId },
    json: override,
  })
  if (!response.ok) throw await sidecarError(response)
  return TeachingPolicyView.assert(await response.json())
}

async function removePolicyOverride(
  chatId: string,
  dial: TeachingDialId,
  tag?: string,
): Promise<TeachingPolicyView> {
  const response = await agentClient.chats[':chatId'].policy.overrides[':dial'].$delete({
    param: { chatId, dial },
    query: tag === undefined ? {} : { tag },
  })
  if (!response.ok) throw await sidecarError(response)
  return TeachingPolicyView.assert(await response.json())
}

async function renamePolicyTag(chatId: string, from: string, to: string): Promise<TagChangeResult> {
  const response = await agentClient.chats[':chatId'].policy.tags.rename.$post({
    param: { chatId },
    json: { from, to },
  })
  if (!response.ok) throw await sidecarError(response)
  return TagChangeResult.assert(await response.json())
}

async function mergePolicyTags(
  chatId: string,
  from: string,
  into: string,
): Promise<TagChangeResult> {
  const response = await agentClient.chats[':chatId'].policy.tags.merge.$post({
    param: { chatId },
    json: { from, into },
  })
  if (!response.ok) throw await sidecarError(response)
  return TagChangeResult.assert(await response.json())
}

async function undoTeachingNote(chatId: string, noteId: string): Promise<TeachingNote> {
  const response = await agentClient.chats[':chatId'].notes[':noteId'].undo.$post({
    param: { chatId, noteId },
  })
  if (!response.ok) throw await sidecarError(response)
  return TeachingNote.assert(await response.json())
}

const DIAL_LABELS: Record<TeachingDialId, string> = {
  guidance: 'Problem guidance',
  sequence: 'Explanation order',
  hint_start: 'First hint',
  questioning: 'Check questions',
  depth: 'Explanation depth',
}

function levelLabel(level: string): string {
  const words = level.replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const PROFILE_NOTE_LEADS = {
  'profile-entry': 'Added to your profile',
  'profile-evidence': 'Seen again for your profile',
  'profile-merge': 'Merged profile entries into',
} as const

function noteText(note: TeachingNote): string {
  if (note.kind !== 'override') return `${PROFILE_NOTE_LEADS[note.kind]}: ${note.text}`
  const where = note.tag === undefined ? '' : ` for ${note.tag}`
  const scope = note.scope === 'project' ? 'this Project' : 'this chat'
  return `${DIAL_LABELS[note.dial]}: ${levelLabel(note.level)}${where} in ${scope}`
}

export {
  DIAL_LABELS,
  getTeachingPolicy,
  levelLabel,
  mergePolicyTags,
  noteText,
  removePolicyOverride,
  renamePolicyTag,
  setPolicyOverride,
  undoTeachingNote,
}
