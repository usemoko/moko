import { ProjectRepoResponse } from '@moko/agent-contract/project-repo'
import type { ProjectRepo } from '@moko/agent-contract/project-repo'

import { agentClient, readChecked } from './agent-client'

async function getProjectRepo(projectId: string): Promise<ProjectRepo | null> {
  const body = await readChecked(
    agentClient.projects[':projectId'].repo.$get({ param: { projectId } }),
    ProjectRepoResponse,
  )
  return body.repo
}

async function attachProjectRepo(projectId: string, rootPath: string): Promise<ProjectRepo | null> {
  const body = await readChecked(
    agentClient.projects[':projectId'].repo.$put({ param: { projectId }, json: { rootPath } }),
    ProjectRepoResponse,
  )
  return body.repo
}

async function detachProjectRepo(projectId: string): Promise<ProjectRepo | null> {
  const body = await readChecked(
    agentClient.projects[':projectId'].repo.$delete({ param: { projectId } }),
    ProjectRepoResponse,
  )
  return body.repo
}

export { attachProjectRepo, detachProjectRepo, getProjectRepo }
export type { ProjectRepo }
