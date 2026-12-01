import { arktypeValidator } from '@hono/arktype-validator'
import { GroundingConfirmationBody, ProjectIdParams } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

import { factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

/**
 * Project grounding confirmation HTTP surface (spec #97).
 *
 * POST /projects/:projectId/grounding-confirmations
 *   body { provider, account } → learning.grounding.confirm → 204 / 404
 *
 * Chat gates on `learning.grounding.isConfirmed` independently of this route.
 *
 * @param {LearningStore} learning - sidecar learning store (confirmations + projects)
 * @returns {{ confirm: ReturnType<typeof factory.createHandlers> }} handler bundle
 */
function createGroundingHandlers(learning: LearningStore) {
  return {
    confirm: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', GroundingConfirmationBody, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const { provider, account } = c.req.valid('json')
        if (!learning.grounding.confirm(projectId, provider, account)) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        return noContent()
      },
    ),
  }
}

export { createGroundingHandlers }
