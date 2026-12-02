import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@moko/ui/components/command'
import { Folder, FolderPlus, House, MessageSquare, Settings, SquarePen } from 'lucide-react'

import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { isMacPlatform } from './use-global-shortcuts'

const ICON = { size: 16, strokeWidth: 1.5, 'aria-hidden': true } as const

type SelectHandler = (run: () => void) => void

function ActionsGroup({ onSelect }: { onSelect: SelectHandler }) {
  const workspace = useWorkspace()
  const navigation = useAppNavigation()
  const mod = isMacPlatform() ? '⌘' : 'Ctrl'

  const handleNewChat = (): void => {
    void workspace.createChat().then((created) => {
      void navigation.chat(created.id, created.projectId ?? undefined)
    })
  }
  const handleNewProject = (): void => workspace.openProjectDialog(null)
  const handleSettings = (): void => void navigation.settings()
  const handleHome = (): void => void navigation.home()

  return (
    <CommandGroup heading="Actions">
      <CommandItem value="New chat" onSelect={() => onSelect(handleNewChat)}>
        <SquarePen {...ICON} />
        New chat
        <CommandShortcut>{mod}N</CommandShortcut>
      </CommandItem>
      <CommandItem value="New Project" onSelect={() => onSelect(handleNewProject)}>
        <FolderPlus {...ICON} />
        New Project
      </CommandItem>
      <CommandItem value="Settings" onSelect={() => onSelect(handleSettings)}>
        <Settings {...ICON} />
        Settings
        <CommandShortcut>{mod},</CommandShortcut>
      </CommandItem>
      <CommandItem value="Home" onSelect={() => onSelect(handleHome)}>
        <House {...ICON} />
        Home
      </CommandItem>
    </CommandGroup>
  )
}

function ProjectsGroup({ onSelect }: { onSelect: SelectHandler }) {
  const { projects } = useWorkspace()
  const navigation = useAppNavigation()
  if (projects.length === 0) return null

  return (
    <CommandGroup heading="Projects">
      {projects.map((project) => (
        <CommandItem
          key={project.id}
          value={`project ${project.id} ${project.title} ${project.goal}`}
          onSelect={() => onSelect(() => void navigation.project(project.id))}
        >
          <Folder {...ICON} />
          {project.title}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

function ChatsGroup({ onSelect }: { onSelect: SelectHandler }) {
  const { chats, projects } = useWorkspace()
  const navigation = useAppNavigation()
  if (chats.length === 0) return null

  return (
    <CommandGroup heading="Chats">
      {chats.map((chat) => {
        const title = chat.title.trim() ? chat.title : 'Untitled chat'
        const projectTitle = projects.find((project) => project.id === chat.projectId)?.title
        const handleOpen = (): void =>
          onSelect(() => void navigation.chat(chat.id, chat.projectId ?? undefined))
        return (
          <CommandItem
            key={chat.id}
            value={`chat ${chat.id} ${title} ${projectTitle ?? ''}`}
            onSelect={handleOpen}
          >
            <MessageSquare {...ICON} />
            {title}
            {projectTitle ? <span className="text-meta">{projectTitle}</span> : null}
          </CommandItem>
        )
      })}
    </CommandGroup>
  )
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const handleSelect: SelectHandler = (run) => {
    onOpenChange(false)
    run()
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <Command>
        <CommandInput placeholder="Search chats, Projects, or actions…" />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          <ActionsGroup onSelect={handleSelect} />
          <ProjectsGroup onSelect={handleSelect} />
          <ChatsGroup onSelect={handleSelect} />
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
