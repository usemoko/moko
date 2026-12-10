import { arktypeValidator } from '@hono/arktype-validator'
import { ChatSharingSettings, ChatSharingUpdate } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

import { checked, factory, failOnInvalid, normalizeJsonBody } from './shared.js'

function createChatSharingHandlers(learning: LearningStore) {
  const read = () => checked(ChatSharingSettings, { accounts: learning.chatSharing.list() })
  return {
    read: factory.createHandlers((c) => c.json(read())),
    update: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ChatSharingUpdate, failOnInvalid),
      (c) => {
        const { provider, account, enabled } = c.req.valid('json')
        learning.chatSharing.set(provider, account, enabled)
        return c.json(read())
      },
    ),
  }
}

export { createChatSharingHandlers }
