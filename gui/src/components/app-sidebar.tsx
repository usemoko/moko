import { Button } from '@moko/ui/components/button'
import { Card } from '@moko/ui/components/card'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from '@moko/ui/components/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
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
  SidebarSeparator,
} from '@moko/ui/components/sidebar'
import { Ellipsis, Folder, House, Plus, Search } from 'lucide-react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import type { ComponentProps, ComponentType, ReactNode } from 'react'

import { ListLayout, listItemMotion, listOrder, useListOrder } from '../lib/motion'
import { chatMenuEntries, ContextEntries, DropdownEntries } from './chat-menu'
import type { MenuEntry } from './chat-menu'

export interface SidebarChat {
  id: string
  title: string
  projectId?: string
  thread?: string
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
  threadsFor?: (chatId: string) => string[]
  onSetThread?: (chatId: string, thread: string | null) => void
  onOpenSources: (projectId: string) => void
  onEditProjectGoal: (projectId: string) => void
  onDeleteProject: (projectId: string) => void
  footer?: ReactNode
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
            <DropdownEntries entries={entries} />
          </DropdownMenuContent>
        </DropdownMenu>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextEntries entries={entries} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

const MotionItem = motion.create(SidebarMenuItem)

function AnimatedItem(props: ComponentProps<typeof MotionItem>) {
  return <MotionItem {...listItemMotion} layoutDependency={useListOrder()} {...props} />
}

const collapse = {
  className: 'flex flex-col overflow-hidden',
  initial: { height: 0, opacity: 0 },
  animate: { height: 'auto', opacity: 1 },
  exit: { height: 0, opacity: 0 },
} as const

function NewAction({
  label,
  onClick,
  hidden,
}: {
  label: string
  onClick: () => void
  hidden: boolean
}) {
  return (
    <SidebarGroupAction
      className="aspect-auto w-auto gap-1 rounded-md bg-sidebar-accent/50 px-2 py-1"
      aria-label={label}
      onClick={onClick}
      hidden={hidden}
    >
      <Plus {...ICON} />
      <span className="text-meta">New</span>
    </SidebarGroupAction>
  )
}

function EmptyGroupCard({ label, onClick }: { label: string; onClick: () => void }) {
  const present = useIsPresent()
  return (
    <Card
      size="sm"
      render={<button type="button" />}
      onClick={onClick}
      inert={!present}
      aria-hidden={present ? undefined : true}
      className="mx-2 flex-row items-center gap-2 border-dashed bg-transparent px-3 text-muted-foreground hover:text-foreground"
    >
      <Plus {...ICON} />
      <span className="text-ui">{label}</span>
    </Card>
  )
}

function ChatRow({
  chat,
  active,
  props,
}: {
  chat: SidebarChat
  active: boolean
  props: AppSidebarProps
}) {
  const title = chat.title.trim() || 'Untitled chat'
  return (
    <RowMenus
      rowAs={AnimatedItem}
      actionLabel={`Actions for ${title}`}
      entries={chatMenuEntries(chat, props.projects, props)}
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

function ProjectRow({ project, props }: { project: SidebarProject; props: AppSidebarProps }) {
  const isActive = props.activeProjectId === project.id
  const title = project.title.trim() || 'Untitled project'
  return (
    <RowMenus
      rowAs={AnimatedItem}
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
  )
}

export function AppSidebar(props: AppSidebarProps) {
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
        <ListLayout order={listOrder(props.projects, props.chats)}>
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
            <SidebarGroupLabel className="mb-1">Projects</SidebarGroupLabel>
            <NewAction
              label="New Project"
              onClick={props.onNewProject}
              hidden={props.projects.length === 0}
            />
            <AnimatePresence initial={false}>
              {props.projects.length === 0 ? (
                <motion.div key="empty" {...collapse}>
                  <EmptyGroupCard label="New Project" onClick={props.onNewProject} />
                </motion.div>
              ) : undefined}
            </AnimatePresence>
            <SidebarMenu>
              <AnimatePresence initial={false}>
                {props.projects.map((project) => (
                  <ProjectRow key={project.id} project={project} props={props} />
                ))}
              </AnimatePresence>
            </SidebarMenu>
          </SidebarGroup>
          <SidebarSeparator className="max-w-[90%] mx-auto bg-sidebar-border/50" />
          <SidebarGroup>
            <SidebarGroupLabel className="mb-1">Chats</SidebarGroupLabel>
            <NewAction
              label="New Chat"
              onClick={() => props.onNewChat()}
              hidden={props.chats.length === 0}
            />
            <AnimatePresence initial={false}>
              {props.chats.length === 0 ? (
                <motion.div key="empty" {...collapse}>
                  <EmptyGroupCard label="New Chat" onClick={() => props.onNewChat()} />
                </motion.div>
              ) : undefined}
            </AnimatePresence>
            <SidebarMenu>
              <AnimatePresence initial={false}>
                {props.chats.map((chat) => (
                  <ChatRow
                    key={chat.id}
                    chat={chat}
                    active={chat.id === props.activeChatId}
                    props={props}
                  />
                ))}
              </AnimatePresence>
            </SidebarMenu>
          </SidebarGroup>
        </ListLayout>
      </SidebarContent>
      {props.footer ? <SidebarFooter>{props.footer}</SidebarFooter> : null}
    </>
  )
}
