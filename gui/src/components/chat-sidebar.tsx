import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@moko/ui/components/alert-dialog'
import { Button } from '@moko/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import { useState } from 'react'

import type { ChatSummary, Project } from '../lib/chat'

/**
 * Workspace sidebar (tickets #85, #92, #94): Projects as compact folders with
 * nested chats, Standalone chats listed separately. Parent owns selection
 * and fetch; this component is presentational plus delete confirmations.
 * Empty store titles render as "Untitled chat". Delete is icon-only so the
 * title button keeps width; the accessible name stays `Delete <title>`.
 * Project menu: Focus, Sources, Goal & path, and confirmed Delete.
 */

interface ChatSidebarProps {
  chats: ChatSummary[]
  projects: Project[]
  selectedId: string | undefined
  /** When true, create / open / delete controls are inert (in-flight IO or stream). */
  disabled?: boolean
  onNewChat: (projectId?: string) => void
  onOpenChat: (chatId: string) => void
  onDeleteChat: (chatId: string) => void
  onNewProject: () => void
  onEditProject: (project: Project) => void
  onDeleteProject: (projectId: string) => void
  /** Open the dedicated Sources view for one Project (ticket #94). */
  onOpenSources: (project: Project) => void
  /** Open Project Focus recap + practice (#93). */
  onOpenProjectFocus: (project: Project) => void
}

function displayTitle(title: string): string {
  return title.trim().length > 0 ? title : 'Untitled chat'
}

/** Decorative folder mark from the desktop-folders prototype (aria-hidden). */
function FolderIcon({ open = false }: { open?: boolean }) {
  const d = open
    ? 'M3 15V6a2 2 0 0 1 2-2h3l2 2h5a2 2 0 0 1 2 2v1 M3 15a1 1 0 0 0 1 1h11a1 1 0 0 0 1-.6l2.5-5A1 1 0 0 0 17.6 9H6a1 1 0 0 0-.9.6z'
    : 'M2 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z'
  return (
    <svg
      aria-hidden="true"
      width={16}
      height={16}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={d} />
    </svg>
  )
}

function ChatRow({
  chat,
  selected,
  disabled,
  onOpen,
  onDelete,
}: {
  chat: ChatSummary
  selected: boolean
  disabled: boolean
  onOpen: () => void
  onDelete: () => void
}) {
  const title = displayTitle(chat.title)
  return (
    <li className="flex min-w-0 items-center gap-1">
      <Button
        type="button"
        variant={selected ? 'secondary' : 'ghost'}
        className={`min-w-0 flex-1 justify-start truncate ${selected ? 'font-semibold' : 'text-muted-foreground'}`}
        aria-current={selected ? 'true' : undefined}
        disabled={disabled}
        onClick={onOpen}
      >
        {title}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="shrink-0"
        disabled={disabled}
        aria-label={`Delete ${title}`}
        onClick={onDelete}
      >
        <span aria-hidden="true">×</span>
      </Button>
    </li>
  )
}

function ChatSidebar({
  chats,
  projects,
  selectedId,
  disabled = false,
  onNewChat,
  onOpenChat,
  onDeleteChat,
  onNewProject,
  onEditProject,
  onDeleteProject,
  onOpenSources,
  onOpenProjectFocus,
}: ChatSidebarProps) {
  const [pendingDeleteChat, setPendingDeleteChat] = useState<ChatSummary | undefined>(undefined)
  const [pendingDeleteProject, setPendingDeleteProject] = useState<Project | undefined>(undefined)

  const standalone = chats.filter((chat) => chat.projectId === undefined)

  return (
    <aside
      aria-label="Chats"
      className="flex w-full flex-col gap-3 border-b border-sidebar-border bg-sidebar p-3 text-sidebar-foreground md:w-56 md:shrink-0 md:border-r md:border-b-0"
    >
      <Button type="button" disabled={disabled} onClick={() => onNewChat()}>
        New chat
      </Button>

      <section aria-label="Projects" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 ps-2">
          <h2 className="text-xs font-medium text-muted-foreground">Projects</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="shrink-0"
            disabled={disabled}
            aria-label="Create Project"
            title="Create Project"
            onClick={onNewProject}
          >
            <span aria-hidden="true">+</span>
          </Button>
        </div>
        <ul className="flex flex-col gap-2">
          {projects.map((project) => {
            const nested = chats.filter((chat) => chat.projectId === project.id)
            const current = nested.some((chat) => chat.id === selectedId)
            return (
              <li key={project.id} className="flex flex-col gap-0.5">
                <div
                  className={`flex min-w-0 items-center gap-0.5 rounded-md ${current ? 'bg-sidebar-border' : ''}`}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2 truncate px-2 py-1.5 text-sm font-medium">
                    <FolderIcon open={current} />
                    <span className="min-w-0 truncate">{project.title}</span>
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="shrink-0"
                          disabled={disabled}
                          aria-label={`Actions for ${project.title}`}
                          title={`Actions for ${project.title}`}
                        />
                      }
                    >
                      <span aria-hidden="true">⋯</span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-44">
                      <DropdownMenuItem
                        disabled={disabled}
                        onClick={() => onOpenProjectFocus(project)}
                      >
                        Focus
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={disabled} onClick={() => onOpenSources(project)}>
                        Sources
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={disabled} onClick={() => onEditProject(project)}>
                        Goal &amp; path
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={disabled}
                        onClick={() => setPendingDeleteProject(project)}
                      >
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0"
                    disabled={disabled}
                    aria-label={`New chat in ${project.title}`}
                    title={`New chat in ${project.title}`}
                    onClick={() => onNewChat(project.id)}
                  >
                    <span aria-hidden="true">✎</span>
                  </Button>
                </div>
                <ul className="flex flex-col gap-0.5 ps-6" aria-label={`Chats in ${project.title}`}>
                  {nested.map((chat) => (
                    <ChatRow
                      key={chat.id}
                      chat={chat}
                      selected={chat.id === selectedId}
                      disabled={disabled}
                      onOpen={() => onOpenChat(chat.id)}
                      onDelete={() => setPendingDeleteChat(chat)}
                    />
                  ))}
                </ul>
              </li>
            )
          })}
        </ul>
      </section>

      <section aria-label="Standalone chats" className="flex flex-col gap-2">
        <h2 className="px-2 text-xs font-medium text-muted-foreground">Standalone chats</h2>
        <ul className="flex flex-col gap-0.5">
          {standalone.map((chat) => (
            <ChatRow
              key={chat.id}
              chat={chat}
              selected={chat.id === selectedId}
              disabled={disabled}
              onOpen={() => onOpenChat(chat.id)}
              onDelete={() => setPendingDeleteChat(chat)}
            />
          ))}
        </ul>
      </section>

      <AlertDialog
        open={pendingDeleteChat !== undefined}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteChat(undefined)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete chat?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteChat
                ? `Delete “${displayTitle(pendingDeleteChat.title)}” and its messages? This cannot be undone.`
                : undefined}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={disabled}
              onClick={() => {
                if (pendingDeleteChat === undefined) {
                  return
                }
                const id = pendingDeleteChat.id
                setPendingDeleteChat(undefined)
                onDeleteChat(id)
              }}
            >
              Delete chat
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingDeleteProject !== undefined}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteProject(undefined)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete project?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteProject
                ? `Delete “${pendingDeleteProject.title}” and all of its chats? This cannot be undone.`
                : undefined}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={disabled}
              onClick={() => {
                if (pendingDeleteProject === undefined) {
                  return
                }
                const id = pendingDeleteProject.id
                setPendingDeleteProject(undefined)
                onDeleteProject(id)
              }}
            >
              Delete project
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  )
}

export { ChatSidebar }
