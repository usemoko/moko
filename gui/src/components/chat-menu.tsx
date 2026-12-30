import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from '@moko/ui/components/context-menu'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@moko/ui/components/dropdown-menu'

export interface MenuEntry {
  label: string
  onSelect?: () => void
  children?: MenuEntry[]
  destructive?: boolean
  separatorBefore?: boolean
}

export interface ChatMenuHandlers {
  onRenameChat: (chatId: string) => void
  onMoveChat?: (chatId: string, projectId: string | null) => void
  onNewProjectFromChat?: (chatId: string) => void
  onDeleteChat: (chatId: string) => void
  threadsFor?: (chatId: string) => string[]
  onSetThread?: (chatId: string, thread: string | null) => void
}

function DropdownEntry({ entry }: { entry: MenuEntry }) {
  if (entry.children !== undefined) {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>{entry.label}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownEntries entries={entry.children} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    )
  }
  return (
    <DropdownMenuItem
      variant={entry.destructive ? 'destructive' : 'default'}
      onClick={entry.onSelect}
    >
      {entry.label}
    </DropdownMenuItem>
  )
}

export function DropdownEntries({ entries }: { entries: MenuEntry[] }) {
  return entries.map((entry) => (
    <div key={entry.label}>
      {entry.separatorBefore ? <DropdownMenuSeparator /> : null}
      <DropdownEntry entry={entry} />
    </div>
  ))
}

function ContextEntry({ entry }: { entry: MenuEntry }) {
  if (entry.children !== undefined) {
    return (
      <ContextMenuSub>
        <ContextMenuSubTrigger>{entry.label}</ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextEntries entries={entry.children} />
        </ContextMenuSubContent>
      </ContextMenuSub>
    )
  }
  return (
    <ContextMenuItem
      variant={entry.destructive ? 'destructive' : 'default'}
      onClick={entry.onSelect}
    >
      {entry.label}
    </ContextMenuItem>
  )
}

export function ContextEntries({ entries }: { entries: MenuEntry[] }) {
  return entries.map((entry) => (
    <div key={entry.label}>
      {entry.separatorBefore ? <ContextMenuSeparator /> : null}
      <ContextEntry entry={entry} />
    </div>
  ))
}

function moveEntries(
  chat: { id: string; projectId?: string | null },
  projects: { id: string; title: string }[],
  { onMoveChat, onNewProjectFromChat }: ChatMenuHandlers,
): MenuEntry[] {
  if (onMoveChat === undefined) return []
  const children: MenuEntry[] = projects
    .filter((project) => project.id !== chat.projectId)
    .map((project) => ({ label: project.title, onSelect: () => onMoveChat(chat.id, project.id) }))
  if (chat.projectId != null) {
    children.push({
      label: 'Standalone',
      onSelect: () => onMoveChat(chat.id, null),
      separatorBefore: children.length > 0,
    })
  } else if (onNewProjectFromChat !== undefined) {
    children.push({
      label: 'New Project…',
      onSelect: () => onNewProjectFromChat(chat.id),
      separatorBefore: children.length > 0,
    })
  }
  return children.length === 0 ? [] : [{ label: 'Move to', children }]
}

function threadEntries(
  chat: { id: string; projectId?: string | null; thread?: string },
  { threadsFor, onSetThread }: ChatMenuHandlers,
): MenuEntry[] {
  if (chat.projectId == null || threadsFor === undefined || onSetThread === undefined) return []
  const children: MenuEntry[] = threadsFor(chat.id)
    .filter((thread) => thread !== chat.thread)
    .map((thread) => ({ label: thread, onSelect: () => onSetThread(chat.id, thread) }))
  if (chat.thread !== undefined) {
    children.push({
      label: 'Unsorted',
      onSelect: () => onSetThread(chat.id, null),
      separatorBefore: children.length > 0,
    })
  }
  return children.length === 0 ? [] : [{ label: 'Move to thread', children }]
}

export function chatMenuEntries(
  chat: { id: string; projectId?: string | null; thread?: string },
  projects: { id: string; title: string }[],
  handlers: ChatMenuHandlers,
): MenuEntry[] {
  return [
    { label: 'Rename', onSelect: () => handlers.onRenameChat(chat.id) },
    ...moveEntries(chat, projects, handlers),
    ...threadEntries(chat, handlers),
    {
      label: 'Delete',
      onSelect: () => handlers.onDeleteChat(chat.id),
      destructive: true,
      separatorBefore: true,
    },
  ]
}
