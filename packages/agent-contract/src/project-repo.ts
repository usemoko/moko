import { type } from 'arktype'

import { lazy } from './lazy.js'

const ProjectRepo = lazy(() =>
  type({
    '+': 'reject',
    rootPath: 'string > 0',
    attachedAt: 'number.integer >= 0',
  }),
)
type ProjectRepo = typeof ProjectRepo.infer

const ProjectRepoAttach = lazy(() => type({ '+': 'reject', rootPath: 'string > 0' }))
type ProjectRepoAttach = typeof ProjectRepoAttach.infer

const ProjectRepoResponse = lazy(() => type({ '+': 'reject', repo: ProjectRepo.or('null') }))
type ProjectRepoResponse = typeof ProjectRepoResponse.infer

export { ProjectRepo, ProjectRepoAttach, ProjectRepoResponse }
