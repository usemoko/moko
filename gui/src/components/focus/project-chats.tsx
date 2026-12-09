import { Button } from '@moko/ui/components/button'
import { IconTile } from '@moko/ui/components/icon-tile'
import { Item } from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import { MessageSquare } from 'lucide-react'

interface ProjectChatsProps {
  chats: { id: string; title: string }[]
  onOpen: (chatId: string) => void
  onNew: () => void
}

export function ProjectChats({ chats, onOpen, onNew }: ProjectChatsProps) {
  return (
    <section aria-label="Project chats" className="flex flex-col gap-3">
      <SectionHeader
        as="p"
        title="Chats"
        action={
          <Button type="button" variant="ghost" size="sm" onClick={onNew}>
            New chat
          </Button>
        }
      />
      <ul className="flex flex-col">
        {chats.map((chat) => (
          <li key={chat.id}>
            <Item
              size="xs"
              render={<button type="button" />}
              className="flex-nowrap gap-3 text-ui"
              onClick={() => onOpen(chat.id)}
            >
              <IconTile size="sm">
                <MessageSquare strokeWidth={1.5} />
              </IconTile>
              <span className="min-w-0 flex-1 truncate">
                {chat.title.trim() ? chat.title : 'Untitled chat'}
              </span>
            </Item>
          </li>
        ))}
      </ul>
    </section>
  )
}
