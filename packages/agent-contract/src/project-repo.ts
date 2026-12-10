import { type } from 'arktype'

const ProjectRepo = type({
  '+': 'reject',
  rootPath: 'string > 0',
  attachedAt: 'number.integer >= 0',
})
type ProjectRepo = typeof ProjectRepo.infer

const ProjectRepoAttach = type({ '+': 'reject', rootPath: 'string > 0' })
type ProjectRepoAttach = typeof ProjectRepoAttach.infer

const ProjectRepoResponse = type({ '+': 'reject', repo: ProjectRepo.or('null') })
type ProjectRepoResponse = typeof ProjectRepoResponse.infer

export { ProjectRepo, ProjectRepoAttach, ProjectRepoResponse }
