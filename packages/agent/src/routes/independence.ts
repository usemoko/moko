import { arktypeValidator } from '@hono/arktype-validator'
import { ProjectIdParams } from '@moko/agent-contract'
import { ProjectIndependenceResponse } from '@moko/agent-contract/independence'
import type { LearningStore } from '@moko/learning'

import { checked, factory, failOnInvalid } from './shared.js'

function createIndependenceHandlers(learning: LearningStore) {
  return {
    readProject: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const independence = learning.independence(projectId)
        if (independence === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        return c.json(checked(ProjectIndependenceResponse, { independence }), 200)
      },
    ),
  }
}

export { createIndependenceHandlers }
