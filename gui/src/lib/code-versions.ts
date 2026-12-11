import { CodeVersion } from '@moko/agent-contract'

import { agentClient, readChecked } from './agent-client'
import type { ChatMessage } from './chat'

export async function getCodeVersion(chatId: string, codeVersionId: string): Promise<CodeVersion> {
  return readChecked(
    agentClient.chats[':chatId']['code-versions'][':codeVersionId'].$get({
      param: { chatId, codeVersionId },
    }),
    CodeVersion,
  )
}

export function latestCodeVersion(messages: readonly ChatMessage[] | undefined): number {
  let latest = 0
  for (const message of messages ?? []) {
    if (message.role !== 'user') continue
    for (const attachment of message.attachments ?? []) {
      if (attachment.kind === 'code') latest = Math.max(latest, attachment.version)
    }
  }
  return latest
}
