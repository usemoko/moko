import { MessageSquare } from 'lucide-react'

import type { ChatSummary, Project } from '../../lib/chat'
import { useAppNavigation } from '../../lib/navigation'

function activityLabel(createdAt: number): string {
  const days = Math.floor((Date.now() - createdAt) / 86_400_000)
  if (days <= 0) {
    return `Today · ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(createdAt)}`
  }
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(createdAt)
}

export function RecentChats({ chats, projects }: { chats: ChatSummary[]; projects: Project[] }) {
  const navigation = useAppNavigation()
  if (chats.length === 0) return null

  const recent = [...chats].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8)
  return (
    <section aria-label="Recent chats" className="flex flex-col gap-2">
      <h2 className="text-overline text-muted-foreground">Recent chats</h2>
      <ul className="divide-y rounded-lg border">
        {recent.map((chat) => {
          const projectTitle = projects.find((project) => project.id === chat.projectId)?.title
          const title = chat.title.trim() || 'New chat'
          return (
            <li key={chat.id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => void navigation.chat(chat.id, chat.projectId ?? undefined)}
              >
                <MessageSquare size={16} strokeWidth={1.5} aria-hidden="true" />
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
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
