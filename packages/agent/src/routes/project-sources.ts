import { arktypeValidator } from '@hono/arktype-validator'
import { ProjectIdParams } from '@moko/agent-contract'
import {
  ProjectSourceCreateBody,
  ProjectSourceDetail,
  ProjectSourceListResponse,
  ProjectSourceParams,
  ProjectSourcePatchBody,
} from '@moko/agent-contract/project-sources'
import type { LearningStore } from '@moko/learning'

import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

/**
 * Project sources HTTP surface (spec #94): list/create/detail/rename-replace/remove.
 * Passages live in the learning store; the client sends name + text only.
 * Reassemble detail text with `source.passages.map((p) => p.text).join('')`.
 */

/**
 * Builds Project sources route handlers over `learning.sources`.
 */
function createProjectSourceHandlers(learning: LearningStore) {
  const { sources } = learning
  return {
    list: factory.createHandlers(arktypeValidator('param', ProjectIdParams, failOnInvalid), (c) => {
      const { projectId } = c.req.valid('param')
      const list = sources.list(projectId)
      if (list === undefined) {
        return c.json({ error: `unknown project: ${projectId}` }, 404)
      }
      return c.json(checked(ProjectSourceListResponse, { sources: list }), 200)
    }),

    create: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProjectSourceCreateBody, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const body = c.req.valid('json')
        const detail = sources.create(projectId, body)
        if (detail === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        return c.json(checked(ProjectSourceDetail, detail), 201)
      },
    ),

    get: factory.createHandlers(
      arktypeValidator('param', ProjectSourceParams, failOnInvalid),
      (c) => {
        const { projectId, sourceId } = c.req.valid('param')
        const detail = sources.read(projectId, sourceId)
        if (detail === undefined) {
          return c.json({ error: `unknown source: ${sourceId}` }, 404)
        }
        return c.json(checked(ProjectSourceDetail, detail), 200)
      },
    ),

    patch: factory.createHandlers(
      arktypeValidator('param', ProjectSourceParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProjectSourcePatchBody, failOnInvalid),
      (c) => {
        const { projectId, sourceId } = c.req.valid('param')
        const body = c.req.valid('json')
        const detail = sources.update(projectId, sourceId, body)
        if (detail === undefined) {
          return c.json({ error: `unknown source: ${sourceId}` }, 404)
        }
        return c.json(checked(ProjectSourceDetail, detail), 200)
      },
    ),

    delete: factory.createHandlers(
      arktypeValidator('param', ProjectSourceParams, failOnInvalid),
      (c) => {
        const { projectId, sourceId } = c.req.valid('param')
        if (!sources.remove(projectId, sourceId)) {
          return c.json({ error: `unknown source: ${sourceId}` }, 404)
        }
        return noContent()
      },
    ),
  }
}

export { createProjectSourceHandlers }
