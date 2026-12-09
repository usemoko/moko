import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { LearningStore } from '@moko/learning'
import { REPO_MODE_GUIDANCE } from '@moko/learning/repo-mode'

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
  projectId: string,
): Promise<RepoMode | undefined> {
  const repo = learning.repo.read(projectId)
  if (repo === undefined) return undefined
  try {
    const reader = await createRepoReader(repo.rootPath)
    return { tools: repoTools(reader), guidance: REPO_MODE_GUIDANCE }
  } catch {
    return undefined
  }
}

export { hasAttachedRepo, prepareRepoMode }
export type { RepoMode }
