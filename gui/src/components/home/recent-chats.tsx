import { IconTile } from '@moko/ui/components/icon-tile'
import { Item } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { MessageSquare } from 'lucide-react'

import type { ChatSummary, Project } from '../../lib/chat'
import { useAppNavigation } from '../../lib/navigation'

function activityLabel(createdAt: number): string {
  const days = Math.floor((Date.now() - createdAt) / 86_400_000)
  if (days <= 0) {
    return `Today · ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(createdAt)}`
  }
  if (days === 1) {
    return 'Yesterday'
  }
  if (days < 7) {
    return `${days} days ago`
  }
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(createdAt)
}

export function RecentChats({ chats, projects }: { chats: ChatSummary[]; projects: Project[] }) {
  const navigation = useAppNavigation()
  if (chats.length === 0) {
    return null
  }

  const recent = [...chats].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8)
  return (
    <section aria-label="Recent chats" className="flex flex-col gap-2">
      <SectionHeader title="Recent chats" />
      <ul className="divide-y overflow-hidden rounded-lg border bg-card">
        {recent.map((chat) => {
          const projectTitle = projects.find((project) => project.id === chat.projectId)?.title
          const title = chat.title.trim() || 'New chat'
          return (
            <li key={chat.id}>
              <Item
                render={<button type="button" />}
                className="min-h-11 flex-nowrap rounded-none"
                onClick={() => void navigation.chat(chat.id, chat.projectId ?? undefined)}
              >
                <IconTile size="sm">
                  <MessageSquare strokeWidth={1.5} />
                </IconTile>
                <span className="min-w-0 flex-1 truncate text-ui">{title}</span>
                {projectTitle ? (
                  <span className="max-w-32 truncate text-meta text-muted-foreground">
                    {projectTitle}
                  </span>
                ) : null}
                <time
                  className="shrink-0 text-meta text-muted-foreground"
                  dateTime={new Date(chat.createdAt).toISOString()}
                >
                  {activityLabel(chat.createdAt)}
                </time>
              </Item>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
