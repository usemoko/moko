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

  const handleProject = (): void => void navigation.project(projectId)
  const handleSwitchAccount = (): void => void navigation.settings()

  if (!project) {
    return <ScreenHeader title="Sources" />
  }

  return (
    <ProjectSources
      key={project.id}
      project={project}
      onProject={handleProject}
      onSwitchAccount={handleSwitchAccount}
    />
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/p/$projectId/sources',
  component: ProjectSourcesScreen,
})

export { ProjectSourcesScreen }
