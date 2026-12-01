import { arktypeValidator } from '@hono/arktype-validator'
import { GroundingConfirmationBody, ProjectIdParams } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

import { factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

function createGroundingHandlers(learning: LearningStore) {
  return {
    confirm: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', GroundingConfirmationBody, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const { provider, account, dataKind } = c.req.valid('json')
        const store = dataKind === 'reused-attempts' ? learning.reuse : learning.grounding
        if (!store.confirm(projectId, provider, account)) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        return noContent()
      },
    ),
  }
}

export { createGroundingHandlers }
