import { arktypeValidator } from '@hono/arktype-validator'
import { AdaptationNote, ChatIdParams } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'
import { type } from 'arktype'

import { checked, factory, failOnInvalid } from './shared.js'

const AdaptationNoteParams = ChatIdParams.merge({ noteId: type('string.uuid') })

function createAdaptationHandlers(learning: LearningStore) {
  return {
    undo: factory.createHandlers(
      arktypeValidator('param', AdaptationNoteParams, failOnInvalid),
      (c) => {
        const { chatId, noteId } = c.req.valid('param')
        const note = learning.adaptation.undo(chatId, noteId)
        if (note === undefined) return c.json({ error: `unknown adaptation: ${noteId}` }, 404)
        return c.json(checked(AdaptationNote, note), 200)
      },
    ),
  }
}

export { createAdaptationHandlers }
