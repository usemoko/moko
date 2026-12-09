import { SectionHeader } from '@moko/ui/components/section-header'
import { MessageSquare } from 'lucide-react'

import type { ChatSummary, Project } from '../../lib/chat'
import { useAppNavigation } from '../../lib/navigation'
import { HomeCard } from './home-card'

const STAGGER_MS = 40

export function recentChats(chats: ChatSummary[]): ChatSummary[] {
  return [...chats].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3)
}

function ContinueCard({
  chat,
  project,
  index,
}: {
  chat: ChatSummary
  project?: Project
  index: number
}) {
  const navigation = useAppNavigation()
  const handleOpen = (): void => void navigation.chat(chat.id, chat.projectId)
  const title = chat.title.trim() === '' ? 'Untitled chat' : chat.title
  return (
    <HomeCard
      onClick={handleOpen}
      icon={<MessageSquare strokeWidth={1.5} />}
      className="duration-[var(--duration-base)] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1"
      style={{ animationDelay: `${index * STAGGER_MS}ms` }}
    >
      <span className="truncate text-heading">{title}</span>
      <span className="truncate text-meta text-muted-foreground">
        {project ? project.title : 'Standalone chat'}
      </span>
    </HomeCard>
  )
}

export function ContinueSection({
  chats,
  projects,
}: {
  chats: ChatSummary[]
  projects: Project[]
}) {
  if (chats.length === 0) {
    return null
  }
  return (
    <section aria-label="Continue" className="flex flex-col gap-2">
      <SectionHeader title="Continue" />
      <div className="grid gap-3 sm:grid-cols-3">
        {recentChats(chats).map((chat, index) => (
          <ContinueCard
            key={chat.id}
            chat={chat}
            index={index}
            project={projects.find((p) => p.id === chat.projectId)}
          />
        ))}
      </div>
    </section>
  )
}
