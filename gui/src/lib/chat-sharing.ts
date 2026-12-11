import { ChatSharingSettings } from '@moko/agent-contract'

import { agentClient, readChecked } from './agent-client'

function getChatSharing(): Promise<ChatSharingSettings> {
  return readChecked(agentClient['chat-sharing'].$get(), ChatSharingSettings)
}

function setChatSharing(enabled: boolean): Promise<ChatSharingSettings> {
  return readChecked(agentClient['chat-sharing'].$put({ json: { enabled } }), ChatSharingSettings)
}

export { getChatSharing, setChatSharing }
