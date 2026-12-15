import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from '@moko/ui/components/context-menu'
import { IconTile } from '@moko/ui/components/icon-tile'
import { Item } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { MessageSquare } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

import type { ChatSummary, Project } from '../../lib/chat'
import { ListLayout, listItemMotion, listOrder } from '../../lib/motion'
import { useAppNavigation } from '../../lib/navigation'
import { chatMenuEntries, ContextEntries } from '../chat-menu'
import { useChatActions } from '../use-chat-actions'
import { activityLabel, lastActive } from './activity-label'

export function RecentChats({ chats, projects }: { chats: ChatSummary[]; projects: Project[] }) {
  const navigation = useAppNavigation()
  const actions = useChatActions()
  if (chats.length === 0) {
    return null
  }

  const recent = [...chats].sort((a, b) => lastActive(b) - lastActive(a)).slice(0, 8)
  const order = listOrder(projects, recent)
  return (
    <section aria-label="Recent chats" className="flex flex-col gap-2">
      <SectionHeader title="Recent chats" />
      <ul className="divide-y overflow-hidden rounded-lg border bg-card">
        <ListLayout order={order}>
          <AnimatePresence initial={false}>
            {recent.map((chat) => {
              const projectTitle = projects.find((project) => project.id === chat.projectId)?.title
              const title = chat.title.trim() || 'New chat'
              return (
                <ContextMenu key={chat.id}>
                  <ContextMenuTrigger
                    render={<motion.li {...listItemMotion} layoutDependency={order} />}
                  >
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
              )
            })}
          </AnimatePresence>
        </ListLayout>
      </ul>
      {actions.confirm}
    </section>
  )
}
