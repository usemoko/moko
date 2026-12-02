import { Button } from '@moko/ui/components/button'

interface ProjectChatsProps {
  chats: { id: string; title: string }[]
  onOpen: (chatId: string) => void
  onNew: () => void
}

export function ProjectChats({ chats, onOpen, onNew }: ProjectChatsProps) {
  return (
    <section aria-label="Project chats" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-overline text-muted-foreground">Chats</p>
        <Button type="button" variant="ghost" size="sm" onClick={onNew}>
          New chat
        </Button>
      </div>
      <ul className="flex flex-col">
        {chats.map((chat) => (
          <li key={chat.id}>
            <button
              type="button"
              className="text-ui w-full rounded-lg px-2 py-2 text-start hover:bg-muted"
              onClick={() => onOpen(chat.id)}
            >
              {chat.title.trim() ? chat.title : 'Untitled chat'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
