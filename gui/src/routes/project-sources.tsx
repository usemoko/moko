import { createRoute, useParams } from '@tanstack/react-router'

import { ProjectSources } from '../components/project-sources'
import { ScreenHeader } from '../components/screen-header'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { Route as appRoute } from './app-layout'

function ProjectSourcesScreen() {
  const { projectId } = useParams({ strict: false })
  const navigation = useAppNavigation()
  const { projects } = useWorkspace()
  const project = projects.find((candidate) => candidate.id === projectId)

  if (projectId === undefined) {
    return
  }

  const handleBack = (): void => void navigation.project(projectId)
  const handleProject = (): void => void navigation.project(projectId)

  return (
    <>
      <ScreenHeader
        crumbs={project ? [{ label: project.title, onClick: handleProject }] : []}
        title="Sources"
      />
      {project ? (
        <ProjectSources key={project.id} project={project} onBack={handleBack} />
      ) : undefined}
    </>
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/p/$projectId/sources',
  component: ProjectSourcesScreen,
})

export { ProjectSourcesScreen }
