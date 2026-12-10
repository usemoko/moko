import { ChatSharingSettings } from '@moko/agent-contract'

import { agentClient, readChecked } from './agent-client'

function getChatSharing(): Promise<ChatSharingSettings> {
  return readChecked(agentClient['chat-sharing'].$get(), ChatSharingSettings)
}

function setChatSharing(
  provider: string,
  account: string,
  enabled: boolean,
): Promise<ChatSharingSettings> {
  return readChecked(
    agentClient['chat-sharing'].$put({ json: { provider, account, enabled } }),
    ChatSharingSettings,
  )
}

export { getChatSharing, setChatSharing }
