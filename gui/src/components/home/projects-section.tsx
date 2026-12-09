import { SectionHeader } from '@moko/ui/components/section-header'
import { FolderOpen, Plus } from 'lucide-react'

import type { ChatSummary, Project } from '../../lib/chat'
import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { HomeCard } from './home-card'

function ProjectCard({ project, chatCount }: { project: Project; chatCount: number }) {
  const navigation = useAppNavigation()
  const handleOpen = (): void => void navigation.project(project.id)
  return (
    <HomeCard onClick={handleOpen} icon={<FolderOpen strokeWidth={1.5} />}>
      <span className="truncate text-heading">{project.title}</span>
      <span className="truncate text-meta text-muted-foreground">
        {project.goal.trim() === '' ? 'No goal yet' : project.goal} · {chatCount}{' '}
        {chatCount === 1 ? 'chat' : 'chats'}
      </span>
    </HomeCard>
  )
}

function NewProjectCard() {
  const { openProjectDialog } = useWorkspace()
  const handleClick = (): void => openProjectDialog(null)
  return (
    <HomeCard
      onClick={handleClick}
      icon={<Plus strokeWidth={1.5} />}
      className="border-dashed bg-transparent"
    >
      <span className="text-heading">New Project</span>
      <span className="text-meta text-muted-foreground">
        Track a learning goal and keep its chats and sources together.
      </span>
    </HomeCard>
  )
}

export function ProjectsSection({
  projects,
  chats,
}: {
  projects: Project[]
  chats: ChatSummary[]
}) {
  return (
    <section aria-label="Projects" className="flex flex-col gap-2">
      <SectionHeader title="Projects" />
      <div className="grid gap-3 sm:grid-cols-2">
        {projects.map((project) => (
          <ProjectCard
            key={project.id}
            project={project}
            chatCount={chats.filter((c) => c.projectId === project.id).length}
          />
        ))}
        <NewProjectCard />
      </div>
    </section>
  )
}
