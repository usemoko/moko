import { Button } from '@moko/ui/components/button'
import { Card } from '@moko/ui/components/card'
import { IconTile } from '@moko/ui/components/icon-tile'
import { SectionHeader } from '@moko/ui/components/section-header'
import { FolderOpen, Plus } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

import type { ChatSummary, Project } from '../../lib/chat'
import { ListLayout, listItemMotion, listOrder } from '../../lib/motion'
import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { activityLabel, lastActive } from './activity-label'
import { HomeCard } from './home-card'

export function latestChat(chats: ChatSummary[], projectId: string): ChatSummary | undefined {
  let latest: ChatSummary | undefined
  for (const chat of chats) {
    if (chat.projectId !== projectId) continue
    if (latest === undefined || lastActive(chat) > lastActive(latest)) latest = chat
  }
  return latest
}

function ProjectCard({ project, chats }: { project: Project; chats: ChatSummary[] }) {
  const navigation = useAppNavigation()
  const { createChat } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const latest = latestChat(chats, project.id)
  const chatCount = chats.filter((chat) => chat.projectId === project.id).length

  const handleOpen = (): void => void navigation.project(project.id)
  const startChat = async (): Promise<void> => {
    setBusy(true)
    try {
      const created = await createChat(project.id)
      void navigation.chat(created.id, project.id)
    } finally {
      setBusy(false)
    }
  }
  const handleContinue = (): void => {
    if (latest === undefined) void startChat()
    else void navigation.chat(latest.id, project.id)
  }

  return (
    <Card size="sm" className="h-full gap-3 px-4" aria-label={project.title}>
      <div className="flex min-w-0 items-center gap-3">
        <IconTile>
          <FolderOpen strokeWidth={1.5} />
        </IconTile>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-heading">{project.title}</span>
          <span className="truncate text-meta text-muted-foreground">
            {activityLabel(lastActive(project))} · {chatCount} {chatCount === 1 ? 'chat' : 'chats'}
          </span>
        </span>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy} onClick={handleContinue}>
          {latest === undefined ? 'Start learning' : 'Continue'}
        </Button>
        {latest === undefined ? undefined : (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void startChat()}>
            New chat
          </Button>
        )}
        <Button size="sm" variant="ghost" className="ms-auto" onClick={handleOpen}>
          Overview
        </Button>
      </div>
    </Card>
  )
}

function NewProjectCard() {
  const { openProjectDialog } = useWorkspace()
  const handleClick = (): void => openProjectDialog(null)
  return (
    <HomeCard
      onClick={handleClick}
      icon={<Plus strokeWidth={1.5} />}
      className="w-full border-dashed bg-transparent"
    >
      <span className="text-heading">New Project</span>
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
  const { openProjectDialog } = useWorkspace()
  const latest = [...projects].sort((a, b) => lastActive(b) - lastActive(a)).slice(0, 4)
  const showCard = latest.length % 2 === 1 || latest.length === 0
  const order = listOrder(latest)
  return (
    <section aria-label="Projects" className="flex flex-col gap-2">
      <SectionHeader
        title="Projects"
        action={
          showCard ? undefined : (
            <Button
              size="xs"
              variant="outline"
              className="rounded-full"
              onClick={() => openProjectDialog(null)}
            >
              <Plus data-icon="inline-start" />
              New Project
            </Button>
          )
        }
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <ListLayout order={order}>
          <AnimatePresence initial={false}>
            {latest.map((project) => (
              <motion.div key={project.id} {...listItemMotion} layoutDependency={order}>
                <ProjectCard project={project} chats={chats} />
              </motion.div>
            ))}
            {showCard ? (
              <motion.div key="new" {...listItemMotion} layoutDependency={order}>
                <NewProjectCard />
              </motion.div>
            ) : undefined}
          </AnimatePresence>
        </ListLayout>
      </div>
    </section>
  )
}
