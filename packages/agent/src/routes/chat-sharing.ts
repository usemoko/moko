import { arktypeValidator } from '@hono/arktype-validator'
import { ChatSharingSettings, ChatSharingUpdate } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

import { checked, factory, failOnInvalid, normalizeJsonBody } from './shared.js'

function createChatSharingHandlers(learning: LearningStore) {
  const read = () => checked(ChatSharingSettings, { enabled: learning.chatSharing.isEnabled() })
  return {
    read: factory.createHandlers((c) => c.json(read())),
    update: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ChatSharingUpdate, failOnInvalid),
      (c) => {
        learning.chatSharing.set(c.req.valid('json').enabled)
        return c.json(read())
      },
    ),
  }
}

export { createChatSharingHandlers }
