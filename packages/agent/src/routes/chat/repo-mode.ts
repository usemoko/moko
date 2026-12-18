import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { Project } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'
import { repoModeGuidance } from '@moko/learning/repo-mode'

import { createRepoReader } from '../../repo/reader.js'
import { repoTools } from './repo-tools.js'

interface RepoMode {
  tools: AgentTool[]
  guidance: string
}

function hasAttachedRepo(learning: LearningStore, projectId: string | undefined): boolean {
  return projectId !== undefined && learning.repo.read(projectId) !== undefined
}

async function prepareRepoMode(
  learning: LearningStore,
  project: Project,
): Promise<RepoMode | undefined> {
  const repo = learning.repo.read(project.id)
  if (repo === undefined) return undefined
  try {
    const reader = await createRepoReader(repo.rootPath)
    return { tools: repoTools(reader), guidance: repoModeGuidance(project, repo.attachedAt) }
  } catch {
    return undefined
  }
}

export { hasAttachedRepo, prepareRepoMode }
export type { RepoMode }
