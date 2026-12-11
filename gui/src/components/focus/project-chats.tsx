import { MessageSquare } from 'lucide-react'

import { activityLabel, lastActive } from '../home/activity-label'

interface ProjectChatsProps {
  chats: { id: string; title: string; createdAt: number; lastActivityAt?: number }[]
  onOpen: (chatId: string) => void
}

export function ProjectChats({ chats, onOpen }: ProjectChatsProps) {
  if (chats.length === 0) return undefined
  const sorted = [...chats].sort((a, b) => lastActive(b) - lastActive(a))
  return (
    <section aria-label="Project chats" className="flex flex-col gap-3">
      <h2 className="text-heading">Chats</h2>
      <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border bg-card">
        {sorted.map((chat) => (
          <li key={chat.id}>
            <button
              type="button"
              className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-start transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground"
              onClick={() => onOpen(chat.id)}
            >
              <MessageSquare
                size={14}
                strokeWidth={1.5}
                aria-hidden="true"
                className="shrink-0 text-muted-foreground"
              />
              <span className="min-w-0 flex-1 truncate text-ui">
                {chat.title.trim() ? chat.title : 'Untitled chat'}
              </span>
              <span className="shrink-0 text-meta text-muted-foreground">
                {activityLabel(lastActive(chat))}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
