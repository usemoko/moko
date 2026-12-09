import { arktypeValidator } from '@hono/arktype-validator'
import { ProjectIdParams } from '@moko/agent-contract'
import { ProjectRepoAttach, ProjectRepoResponse } from '@moko/agent-contract/project-repo'
import type { LearningStore } from '@moko/learning'

import { RepoAccessError, resolveRoot } from '../repo/reader.js'
import { checked, factory, failOnInvalid, normalizeJsonBody } from './shared.js'

function createProjectRepoHandlers(learning: LearningStore) {
  const unknownProject = (projectId: string) => ({ error: `unknown project: ${projectId}` })

  return {
    read: factory.createHandlers(arktypeValidator('param', ProjectIdParams, failOnInvalid), (c) => {
      const { projectId } = c.req.valid('param')
      if (learning.readProject(projectId) === undefined) {
        return c.json(unknownProject(projectId), 404)
      }
      const repo = learning.repo.read(projectId) ?? null
      return c.json(checked(ProjectRepoResponse, { repo }), 200)
    }),

    attach: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProjectRepoAttach, failOnInvalid),
      async (c) => {
        const { projectId } = c.req.valid('param')
        if (learning.readProject(projectId) === undefined) {
          return c.json(unknownProject(projectId), 404)
        }
        let rootPath: string
        try {
          rootPath = await resolveRoot(c.req.valid('json').rootPath)
        } catch (error) {
          if (error instanceof RepoAccessError) return c.json({ error: error.message }, 400)
          return c.json({ error: 'The project folder could not be read.' }, 400)
        }
        const repo = learning.repo.attach(projectId, rootPath)
        if (repo === undefined) return c.json(unknownProject(projectId), 404)
        return c.json(checked(ProjectRepoResponse, { repo }), 200)
      },
    ),

    detach: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        if (learning.readProject(projectId) === undefined) {
          return c.json(unknownProject(projectId), 404)
        }
        learning.repo.detach(projectId)
        return c.json(checked(ProjectRepoResponse, { repo: null }), 200)
      },
    ),
  }
}

export { createProjectRepoHandlers }
