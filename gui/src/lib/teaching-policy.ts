import { TeachingNote } from '@moko/agent-contract'
import type { NoteScopeChoice, TeachingDialId, TeachingDialLevel } from '@moko/agent-contract'
import { TagChangeResult, TeachingPolicyView } from '@moko/agent-contract/teaching-policy'

import { agentClient, readChecked } from './agent-client'

type PolicyScopeRef = { kind: 'chat'; chatId: string } | { kind: 'project'; projectId: string }

function getTeachingPolicy(scope: PolicyScopeRef): Promise<TeachingPolicyView> {
  const request =
    scope.kind === 'chat'
      ? agentClient.chats[':chatId'].policy.$get({ param: { chatId: scope.chatId } })
      : agentClient.projects[':projectId'].policy.$get({ param: { projectId: scope.projectId } })
  return readChecked(request, TeachingPolicyView)
}

function setPolicyOverride(
  scope: PolicyScopeRef,
  override: { dial: TeachingDialId; level: TeachingDialLevel; tag?: string },
): Promise<TeachingPolicyView> {
  const request =
    scope.kind === 'chat'
      ? agentClient.chats[':chatId'].policy.overrides.$put({
          param: { chatId: scope.chatId },
          json: override,
        })
      : agentClient.projects[':projectId'].policy.overrides.$put({
          param: { projectId: scope.projectId },
          json: override,
        })
  return readChecked(request, TeachingPolicyView)
}

function removePolicyOverride(
  scope: PolicyScopeRef,
  dial: TeachingDialId,
  tag?: string,
): Promise<TeachingPolicyView> {
  const query = tag === undefined ? {} : { tag }
  const request =
    scope.kind === 'chat'
      ? agentClient.chats[':chatId'].policy.overrides[':dial'].$delete({
          param: { chatId: scope.chatId, dial },
          query,
        })
      : agentClient.projects[':projectId'].policy.overrides[':dial'].$delete({
          param: { projectId: scope.projectId, dial },
          query,
        })
  return readChecked(request, TeachingPolicyView)
}

function renamePolicyTag(
  scope: PolicyScopeRef,
  from: string,
  to: string,
): Promise<TagChangeResult> {
  const json = { from, to }
  const request =
    scope.kind === 'chat'
      ? agentClient.chats[':chatId'].policy.tags.rename.$post({
          param: { chatId: scope.chatId },
          json,
        })
      : agentClient.projects[':projectId'].policy.tags.rename.$post({
          param: { projectId: scope.projectId },
          json,
        })
  return readChecked(request, TagChangeResult)
}

function mergePolicyTags(
  scope: PolicyScopeRef,
  from: string,
  into: string,
): Promise<TagChangeResult> {
  const json = { from, into }
  const request =
    scope.kind === 'chat'
      ? agentClient.chats[':chatId'].policy.tags.merge.$post({
          param: { chatId: scope.chatId },
          json,
        })
      : agentClient.projects[':projectId'].policy.tags.merge.$post({
          param: { projectId: scope.projectId },
          json,
        })
  return readChecked(request, TagChangeResult)
}

function undoTeachingNote(chatId: string, noteId: string): Promise<TeachingNote> {
  return readChecked(
    agentClient.chats[':chatId'].notes[':noteId'].undo.$post({ param: { chatId, noteId } }),
    TeachingNote,
  )
}

function chooseTeachingNoteScope(
  chatId: string,
  noteId: string,
  scope: NoteScopeChoice,
): Promise<TeachingNote> {
  return readChecked(
    agentClient.chats[':chatId'].notes[':noteId'].scope.$post({
      param: { chatId, noteId },
      json: { scope },
    }),
    TeachingNote,
  )
}

export {
  chooseTeachingNoteScope,
  getTeachingPolicy,
  mergePolicyTags,
  removePolicyOverride,
  renamePolicyTag,
  setPolicyOverride,
  undoTeachingNote,
}
export type { PolicyScopeRef }
