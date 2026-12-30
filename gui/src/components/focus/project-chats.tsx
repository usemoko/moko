import type { ChatSummary, Project } from '@moko/agent-contract'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from '@moko/ui/components/context-menu'
import { IconTile } from '@moko/ui/components/icon-tile'
import { Item } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { MessageSquare } from 'lucide-react'

import { projectThreads, UNSORTED } from '../../lib/threads'
import { useWorkspace } from '../../lib/workspace'
import { chatMenuEntries, ContextEntries } from '../chat-menu'
import { activityLabel, lastActive } from '../home/activity-label'
import { useChatActions } from '../use-chat-actions'

interface ProjectChatsProps {
  project: Project | undefined
  chats: ChatSummary[]
  onOpen: (chatId: string) => void
}

function ChatList({ chats, onOpen }: { chats: ChatSummary[]; onOpen: (chatId: string) => void }) {
  const { projects } = useWorkspace()
  const actions = useChatActions()
  return (
    <>
      <ul className="divide-y overflow-hidden rounded-lg border bg-card">
        {chats.map((chat) => (
          <ContextMenu key={chat.id}>
            <ContextMenuTrigger render={<li />}>
              <Item
                render={<button type="button" />}
                className="min-h-11 flex-nowrap rounded-none"
                onClick={() => onOpen(chat.id)}
              >
                <IconTile size="sm">
                  <MessageSquare strokeWidth={1.5} />
                </IconTile>
                <span className="min-w-0 flex-1 truncate text-ui">
                  {chat.title.trim() ? chat.title : 'Untitled chat'}
                </span>
                <time
                  className="shrink-0 text-meta text-muted-foreground"
                  dateTime={new Date(lastActive(chat)).toISOString()}
                >
                  {activityLabel(lastActive(chat))}
                </time>
              </Item>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextEntries entries={chatMenuEntries(chat, projects, actions)} />
            </ContextMenuContent>
          </ContextMenu>
        ))}
      </ul>
      {actions.confirm}
    </>
  )
}

export function ProjectChats({ project, chats, onOpen }: ProjectChatsProps) {
  if (chats.length === 0) return undefined
  const sorted = [...chats].sort((a, b) => lastActive(b) - lastActive(a))
  const threads = projectThreads(project, chats)
  if (threads.length === 0) {
    return (
      <section aria-label="Project chats" className="flex flex-col gap-2">
        <SectionHeader title="Chats" />
        <ChatList chats={sorted} onOpen={onOpen} />
      </section>
    )
  }
  const groups = [
    ...threads.map((thread) => ({
      name: thread,
      chats: sorted.filter((chat) => chat.thread === thread),
    })),
    { name: UNSORTED, chats: sorted.filter((chat) => chat.thread === undefined) },
  ].filter((group) => group.chats.length > 0)
  return (
    <section aria-label="Project chats" className="flex flex-col gap-4">
      <SectionHeader title="Chats" />
      {groups.map((group) => (
        <div key={group.name} className="flex flex-col gap-2">
          <h3 className="text-meta text-muted-foreground">{group.name}</h3>
          <ChatList chats={group.chats} onOpen={onOpen} />
        </div>
      ))}
    </section>
  )
}
