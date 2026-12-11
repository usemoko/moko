import { Button } from '@moko/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@moko/ui/components/collapsible'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@moko/ui/components/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarSeparator,
} from '@moko/ui/components/sidebar'
import { ChevronRight, Ellipsis, Folder, House, Plus, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'

export interface SidebarChat {
  id: string
  title: string
  projectId?: string
  practicePending?: boolean
  streaming?: boolean
}
export interface SidebarProject {
  id: string
  title: string
}
export interface AppSidebarProps {
  projects: SidebarProject[]
  chats: SidebarChat[]
  activeChatId?: string
  activeProjectId?: string
  onHome: () => void
  onSearch: () => void
  onNewChat: (projectId?: string) => void
  onNewProject: () => void
  onOpenChat: (chatId: string) => void
  onOpenProject: (projectId: string) => void
  onRenameChat: (chatId: string) => void
  onMoveChat?: (chatId: string, projectId: string | null) => void
  onNewProjectFromChat?: (chatId: string) => void
  onDeleteChat: (chatId: string) => void
  onOpenSources: (projectId: string) => void
  onEditProjectGoal: (projectId: string) => void
  onDeleteProject: (projectId: string) => void
  footer?: ReactNode
}

interface MenuEntry {
  label: string
  onSelect?: () => void
  children?: MenuEntry[]
  destructive?: boolean
  separatorBefore?: boolean
}

function DropdownEntry({ entry }: { entry: MenuEntry }) {
  if (entry.children !== undefined) {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>{entry.label}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          {entry.children.map((child) => (
            <div key={child.label}>
              {child.separatorBefore ? <DropdownMenuSeparator /> : null}
              <DropdownEntry entry={child} />
            </div>
          ))}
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

function ContextEntry({ entry }: { entry: MenuEntry }) {
  if (entry.children !== undefined) {
    return (
      <ContextMenuSub>
        <ContextMenuSubTrigger>{entry.label}</ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {entry.children.map((child) => (
            <div key={child.label}>
              {child.separatorBefore ? <ContextMenuSeparator /> : null}
              <ContextEntry entry={child} />
            </div>
          ))}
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

const ICON = { size: 12, strokeWidth: 1.5, 'aria-hidden': true } as const

function RowMenus({
  entries,
  actionLabel,
  rowAs: Row,
  children,
}: {
  entries: MenuEntry[]
  actionLabel: string
  rowAs: ComponentType<{ children?: ReactNode }>
  children: ReactNode
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<Row />}>
        {children}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuAction className="rounded-md" showOnHover aria-label={actionLabel} />
            }
          >
            <Ellipsis {...ICON} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {entries.map((entry) => (
              <div key={entry.label}>
                {entry.separatorBefore ? <DropdownMenuSeparator /> : null}
                <DropdownEntry entry={entry} />
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </ContextMenuTrigger>
      <ContextMenuContent>
        {entries.map((entry) => (
          <div key={entry.label}>
            {entry.separatorBefore ? <ContextMenuSeparator /> : null}
            <ContextEntry entry={entry} />
          </div>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  )
}

function ProjectLine({ children }: { children?: ReactNode }) {
  return <div className="group/menu-item relative flex items-center gap-1">{children}</div>
}

function moveEntries(chat: SidebarChat, props: AppSidebarProps): MenuEntry[] {
  const { onMoveChat, onNewProjectFromChat } = props
  if (onMoveChat === undefined) return []
  const children: MenuEntry[] = props.projects
    .filter((project) => project.id !== chat.projectId)
    .map((project) => ({ label: project.title, onSelect: () => onMoveChat(chat.id, project.id) }))
  if (chat.projectId !== undefined) {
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

function ChatRow({
  chat,
  active,
  nested,
  props,
}: {
  chat: SidebarChat
  active: boolean
  nested: boolean
  props: AppSidebarProps
}) {
  const title = chat.title.trim() || 'Untitled chat'
  return (
    <RowMenus
      rowAs={nested ? SidebarMenuSubItem : SidebarMenuItem}
      actionLabel={`Actions for ${title}`}
      entries={[
        { label: 'Rename', onSelect: () => props.onRenameChat(chat.id) },
        ...moveEntries(chat, props),
        {
          label: 'Delete',
          onSelect: () => props.onDeleteChat(chat.id),
          destructive: true,
          separatorBefore: true,
        },
      ]}
    >
      <SidebarMenuButton
        className="rounded-md"
        isActive={active}
        aria-current={active ? 'page' : undefined}
        onClick={() => props.onOpenChat(chat.id)}
      >
        <span className="min-w-0 flex-1 truncate text-ui">{title}</span>
        {chat.practicePending ? (
          <span className="size-1.5 shrink-0 rounded-full bg-warning">
            <span className="sr-only">Practice in progress</span>
          </span>
        ) : null}
        {chat.streaming ? (
          <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-warning">
            <span className="sr-only">Replying</span>
          </span>
        ) : null}
      </SidebarMenuButton>
    </RowMenus>
  )
}

function ProjectRow({
  project,
  chats,
  props,
}: {
  project: SidebarProject
  chats: SidebarChat[]
  props: AppSidebarProps
}) {
  const containsActive = chats.some((chat) => chat.id === props.activeChatId)
  const isActive = props.activeProjectId === project.id
  const [open, setOpen] = useState(containsActive || isActive)
  useEffect(() => {
    if (containsActive || isActive) {
      setOpen(true)
    }
  }, [containsActive, isActive])
  const title = project.title.trim() || 'Untitled project'

  return (
    <Collapsible open={open} onOpenChange={setOpen} render={<li />}>
      <RowMenus
        rowAs={ProjectLine}
        actionLabel={`Actions for ${title}`}
        entries={[
          { label: 'Open', onSelect: () => props.onOpenProject(project.id) },
          { label: 'New chat', onSelect: () => props.onNewChat(project.id) },
          { label: 'Sources', onSelect: () => props.onOpenSources(project.id) },
          { label: 'Edit goal', onSelect: () => props.onEditProjectGoal(project.id) },
          {
            label: 'Delete',
            onSelect: () => props.onDeleteProject(project.id),
            destructive: true,
            separatorBefore: true,
          },
        ]}
      >
        <CollapsibleTrigger
          render={<Button variant="ghost" size="icon-xs" aria-label={`Toggle ${title}`} />}
        >
          <ChevronRight
            {...ICON}
            className={open ? 'rotate-90 transition-transform' : 'transition-transform'}
          />
        </CollapsibleTrigger>
        <SidebarMenuButton
          className="rounded-md"
          isActive={isActive}
          aria-current={isActive ? 'page' : undefined}
          onClick={() => props.onOpenProject(project.id)}
        >
          <Folder {...ICON} />
          <span className="min-w-0 flex-1 truncate text-ui">{title}</span>
        </SidebarMenuButton>
      </RowMenus>
      <CollapsibleContent>
        <SidebarMenuSub>
          {chats.map((chat) => (
            <ChatRow
              key={chat.id}
              chat={chat}
              active={chat.id === props.activeChatId}
              nested
              props={props}
            />
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function AppSidebar(props: AppSidebarProps) {
  const standalone = props.chats.filter((chat) => !chat.projectId)

  return (
    <>
      <SidebarHeader>
        <div className="flex items-center justify-between gap-2">
          <span className="ps-2 text-heading">Moko</span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Search" onClick={props.onSearch}>
              <Search {...ICON} />
            </Button>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent className="gap-2">
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton className="rounded-md" onClick={props.onHome}>
                <House {...ICON} />
                <span className="text-ui">Home</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarSeparator className="max-w-[90%] mx-auto bg-sidebar-border/50" />
        <SidebarGroup>
          <SidebarGroupLabel className="mb-1">Workspaces</SidebarGroupLabel>
          <SidebarGroupAction
            className="aspect-auto w-auto gap-1 rounded-md bg-sidebar-accent/50 px-2 py-1"
            aria-label="New Workspace"
            onClick={props.onNewProject}
          >
            <Plus {...ICON} />
            <span className="text-meta">New</span>
          </SidebarGroupAction>
          <SidebarMenu>
            {props.projects.map((project) => (
              <ProjectRow
                key={project.id}
                project={project}
                chats={props.chats.filter((chat) => chat.projectId === project.id)}
                props={props}
              />
            ))}
          </SidebarMenu>
        </SidebarGroup>
        <SidebarSeparator className="max-w-[90%] mx-auto bg-sidebar-border/50" />
        <SidebarGroup>
          <SidebarGroupLabel className="mb-1">Chats</SidebarGroupLabel>
          <SidebarGroupAction
            className="aspect-auto w-auto gap-1 rounded-md bg-sidebar-accent/50 px-2 py-1"
            aria-label="New Chat"
            onClick={() => props.onNewChat()}
          >
            <Plus {...ICON} />
            <span className="text-meta">New</span>
          </SidebarGroupAction>
          <SidebarMenu>
            {standalone.map((chat) => (
              <ChatRow
                key={chat.id}
                chat={chat}
                active={chat.id === props.activeChatId}
                nested={false}
                props={props}
              />
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      {props.footer ? <SidebarFooter>{props.footer}</SidebarFooter> : null}
    </>
  )
}
