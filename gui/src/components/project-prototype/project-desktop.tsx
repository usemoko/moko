import { Button } from '@moko/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import { Textarea } from '@moko/ui/components/textarea'

import type { Project } from './project-example'

const icons = {
  folder: 'M2 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z',
  open: 'M3 15V6a2 2 0 0 1 2-2h3l2 2h5a2 2 0 0 1 2 2v1 M3 15a1 1 0 0 0 1 1h11a1 1 0 0 0 1-.6l2.5-5A1 1 0 0 0 17.6 9H6a1 1 0 0 0-.9.6z',
  compose:
    'M8 4H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-3 M8 12l1-3 6-6a1.4 1.4 0 0 1 2 2l-6 6z',
  more: 'M4 10h.01 M10 10h.01 M16 10h.01',
  plus: 'M10 4v12 M4 10h12',
  send: 'M10 16V4 M5 9l5-5 5 5',
  sources: 'M6 3h8l3 3v11H6z M13 3v4h4 M9 10h5 M9 13h5',
  focus: 'M7 3H3v4 M13 3h4v4 M3 13v4h4 M17 13v4h-4 M8 10h4 M10 8v4',
}

function DesktopIcon({ name, size = 16 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 2.5 : 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  )
}

const row =
  'flex min-h-8 min-w-0 items-center gap-2 rounded-md px-2 text-start hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
const iconButton =
  'grid size-8 shrink-0 place-items-center rounded-md hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'

function ProjectDesktopSidebar({
  projects,
  projectId,
  activeChat,
  standaloneChats,
  create,
  openStandalone,
  draft,
  openProject,
  openChat,
}: {
  projects: Project[]
  projectId: number | null
  activeChat: string | null
  standaloneChats: string[]
  create: (trigger: HTMLElement) => void
  openStandalone: (title: string) => void
  draft: (id: number | null) => void
  openProject: (id: number, view: 'focus' | 'details' | 'sources') => void
  openChat: (id: number, title: string) => void
}) {
  return (
    <aside className="min-w-0 p-3 text-sm" aria-label="Workspace sidebar">
      <div className="mx-2 mb-4 flex items-center justify-between gap-2">
        <strong className="text-lg font-semibold">Moko</strong>
        <span className="text-xs font-medium text-secondary-foreground">Prototype</span>
      </div>
      <nav aria-label="Workspace" className="grid gap-5">
        <button type="button" className={row} onClick={() => draft(null)}>
          <DesktopIcon name="compose" /> New chat
        </button>
        <section aria-label="Projects" className="grid gap-2">
          <div className="flex items-center justify-between gap-2 ps-2">
            <h2 className="text-xs font-medium text-secondary-foreground">Projects</h2>
            <button
              type="button"
              className={iconButton}
              aria-label="Create Project"
              title="Create Project"
              onClick={(event) => create(event.currentTarget)}
            >
              <DesktopIcon name="plus" />
            </button>
          </div>
          <ul className="grid gap-3">
            {projects.map((project) => {
              const current = projectId === project.id
              return (
                <li key={project.id} className="grid gap-0.5">
                  <div
                    className={`grid grid-cols-[minmax(0,1fr)_auto_auto] items-start rounded-lg ${current ? 'bg-sidebar-border' : ''}`}
                  >
                    <button
                      type="button"
                      className={`${row} font-medium`}
                      aria-current={current ? 'true' : undefined}
                      onClick={() => openProject(project.id, 'focus')}
                    >
                      <DesktopIcon name={current ? 'open' : 'folder'} />
                      <span className="min-w-0 wrap-anywhere">{project.title}</span>
                    </button>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <button
                            type="button"
                            className={iconButton}
                            aria-label={`Actions for ${project.title}`}
                            title={`Actions for ${project.title}`}
                          />
                        }
                      >
                        <DesktopIcon name="more" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        className="dark w-52 rounded-xl bg-secondary p-1.5 text-foreground overscroll-contain motion-reduce:animate-none [&_[data-slot=dropdown-menu-item]]:rounded-lg [&_[data-slot=dropdown-menu-item]]:text-sm [&_[data-slot=dropdown-menu-item]:focus]:bg-sidebar-border [&_[data-slot=dropdown-menu-item]:focus]:text-foreground"
                      >
                        <DropdownMenuItem onClick={() => openProject(project.id, 'details')}>
                          <DesktopIcon name="compose" /> Edit goal &amp; path
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openProject(project.id, 'sources')}>
                          <DesktopIcon name="sources" /> Sources ({project.sources.length})
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openProject(project.id, 'focus')}>
                          <DesktopIcon name="focus" /> Open Focus
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={`New chat in ${project.title}`}
                      title={`New chat in ${project.title}`}
                      onClick={() => draft(project.id)}
                    >
                      <DesktopIcon name="compose" />
                    </button>
                  </div>
                  <ul className="grid gap-0.5 ps-6" aria-label={`Chats in ${project.title}`}>
                    {project.chats.map((title) => (
                      <li key={title}>
                        <button
                          type="button"
                          className={`${row} w-full wrap-anywhere ${current && activeChat === title ? 'bg-sidebar-border font-semibold' : 'text-secondary-foreground'}`}
                          aria-current={current && activeChat === title ? 'page' : undefined}
                          onClick={() => openChat(project.id, title)}
                        >
                          {title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              )
            })}
          </ul>
        </section>
        {standaloneChats.length > 0 && (
          <section aria-label="Standalone chats" className="grid gap-2">
            <h2 className="px-2 text-xs font-medium text-secondary-foreground">Standalone chats</h2>
            <ul className="grid gap-0.5">
              {standaloneChats.map((title) => (
                <li key={title}>
                  <button
                    type="button"
                    className={`${row} w-full wrap-anywhere ${projectId === null && activeChat === title ? 'bg-sidebar-border font-semibold' : 'text-secondary-foreground'}`}
                    aria-current={projectId === null && activeChat === title ? 'page' : undefined}
                    onClick={() => openStandalone(title)}
                  >
                    {title}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </nav>
    </aside>
  )
}

function DesktopDraft({ project, send }: { project?: Project; send: (message: string) => void }) {
  return (
    <div className="grid flex-1 grid-rows-[minmax(10rem,1fr)_auto] gap-8">
      <div className="grid content-center justify-items-center gap-4 text-center">
        <span className="text-secondary-foreground">
          <DesktopIcon name={project ? 'open' : 'compose'} size={38} />
        </span>
        <h1 tabIndex={-1} className="text-2xl font-medium outline-none">
          {project
            ? `What would you like to learn in ${project.title}?`
            : 'What would you like to learn?'}
        </h1>
      </div>
      <form
        className="mx-auto grid w-full max-w-2xl gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const text = String(new FormData(event.currentTarget).get('message')).trim()
          if (text) send(text)
        }}
      >
        <div className="grid gap-2 rounded-2xl border border-muted-foreground bg-secondary p-3">
          <label className="sr-only" htmlFor="desktop-message">
            Message
          </label>
          <Textarea
            key={project?.id ?? 'standalone'}
            id="desktop-message"
            name="message"
            required
            placeholder="Ask a question or describe what you want to learn"
            className="min-h-14 resize-y rounded-lg border-0 bg-transparent text-sm dark:bg-transparent"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-xs text-secondary-foreground">
              <DesktopIcon name={project ? 'folder' : 'compose'} />
              {project?.title ?? 'Standalone chat'}
            </span>
            <Button type="submit" aria-label="Send message" size="icon" className="rounded-full">
              <DesktopIcon name="send" />
            </Button>
          </div>
        </div>
        <p className="text-center text-xs text-muted-foreground">
          Messages stay in this preview. No model is contacted.
        </p>
      </form>
    </div>
  )
}

export { DesktopDraft, DesktopIcon, ProjectDesktopSidebar }
