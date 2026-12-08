import { arktypeValidator } from '@hono/arktype-validator'
import { GroundingConfirmationBody, ProjectIdParams } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

import type { PolicyGenerator } from '../policy-generation.js'
import { factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

function createGroundingHandlers(learning: LearningStore, generator?: PolicyGenerator) {
  return {
    confirm: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', GroundingConfirmationBody, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const { provider, account, dataKind } = c.req.valid('json')
        const store = dataKind === 'reused-attempts' ? learning.reuse : learning.grounding
        const newlyConsented = !store.isConfirmed(projectId, provider, account)
        if (!store.confirm(projectId, provider, account)) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        if (dataKind === 'reused-attempts' && newlyConsented) {
          generator?.afterReuseConsent(projectId)
        }
        return noContent()
      },
    ),
  }
}

export { createGroundingHandlers }
