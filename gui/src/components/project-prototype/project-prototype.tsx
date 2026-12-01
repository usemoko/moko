// Throwaway: compare where Project controls belong on the desktop chat route.
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@moko/ui/components/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@moko/ui/components/dialog'
import { useEffect, useRef, useState } from 'react'

import { DesktopDraft, DesktopIcon, ProjectDesktopSidebar } from './project-desktop'
import { desktopExamples, example, standalone } from './project-example'
import type { Project, Source } from './project-example'
import { FocusReturn, PracticeEditor, ProjectConversation } from './project-learning'
import type { Practice } from './project-learning'
import {
  GoalAndPath,
  ProjectDisclosure,
  ProjectSources,
  SetupProject,
  chatSource,
} from './project-management'
import { ProjectVariantPicker } from './project-variant-picker'
import type { ProjectVariant } from './project-variant-picker'

type View =
  | 'standalone'
  | 'projects'
  | 'setup'
  | 'home'
  | 'details'
  | 'sources'
  | 'focus'
  | 'chat'
  | 'practice'
  | 'draft'
const practiceChat = 'A pinned read still returns v1'
const emptyPractice: Practice = { response: '', hinted: false, revealed: false, submitted: false }
const toolbarClass = 'flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3'
const navButtonClass =
  'h-auto min-h-8 w-full justify-start whitespace-normal text-start aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground'

function ProjectPrototype({
  variant,
  onVariantChange,
}: {
  variant: ProjectVariant
  onVariantChange: (variant: ProjectVariant) => void
}) {
  const desktop = variant === 'desktop-folders'
  const [projects, setProjects] = useState(desktopExamples)
  const [projectId, setProjectId] = useState<number | null>(desktop ? example.id : null)
  const [view, setView] = useState<View>(desktop ? 'draft' : 'standalone')
  const [chat, setChat] = useState(standalone)
  const [standaloneChats, setStandaloneChats] = useState([standalone])
  const [startedFromChat, setStartedFromChat] = useState<string | null>(null)
  const [returnTo, setReturnTo] = useState<View>('standalone')
  const [createOpen, setCreateOpen] = useState(false)
  const [desktopNavOpen, setDesktopNavOpen] = useState(false)
  const createTrigger = useRef<HTMLElement | null>(null)
  const [lines, setLines] = useState<Record<string, string[]>>({})
  const [practices, setPractices] = useState<Record<number, Practice>>({})
  const [dialogPage, setDialogPage] = useState<'menu' | 'details' | 'sources'>('menu')
  const [menuOpen, setMenuOpen] = useState(false)
  const main = useRef<HTMLElement>(null)
  const menuTitle = useRef<HTMLHeadingElement>(null)
  const menuNavigated = useRef(false)
  const project = projects.find((item) => item.id === projectId)
  const detachedChats = standaloneChats.filter(
    (title) => !projects.some((item) => item.includedChat === title),
  )
  const originalProject = projects.find((item) => item.includedChat === standalone)
  const showProject = project && !['standalone', 'projects', 'setup'].includes(view)
  const showRail = variant === 'sidebar' && view !== 'practice' && view !== 'setup'
  const showContext = showProject && view !== 'practice'
  const messageKey = standaloneChats.includes(chat) ? `standalone:${chat}` : `${projectId}:${chat}`
  const practice = project && practices[project.id]

  useEffect(() => {
    main.current?.querySelector('h1')?.focus()
  }, [view, projectId, chat])

  useEffect(() => {
    if (menuOpen) menuTitle.current?.focus()
  }, [dialogPage, menuOpen])

  function show(view: View) {
    if (menuOpen) {
      menuNavigated.current = true
      setMenuOpen(false)
    }
    setDesktopNavOpen(false)
    setView(view)
  }

  function startProject(fromChat: boolean, trigger?: HTMLElement) {
    setStartedFromChat(fromChat ? chat : null)
    if (desktop) {
      createTrigger.current = trigger ?? null
      setCreateOpen(true)
      return
    }
    setReturnTo(view)
    show('setup')
  }

  function createProject(
    goal: string,
    path: string,
    includedChat: string | null,
    options?: { title: string; sources: Source[] },
  ) {
    const firstChat = includedChat ?? 'First Project chat'
    const id = projects.length
    setProjects([
      ...projects,
      {
        id,
        title: options?.title ?? goal,
        goal,
        path,
        includedChat,
        proposal: null,
        example: false,
        chats: [firstChat],
        sources: options?.sources ?? [],
      },
    ])
    setCreateOpen(false)
    setProjectId(id)
    setChat(firstChat)
    show('chat')
  }

  function openStandalone(title = standalone) {
    const owner = projects.find((item) => item.includedChat === title)
    setChat(title)
    setProjectId(owner?.id ?? null)
    show(owner ? 'chat' : 'standalone')
  }

  function updateProject(change: Partial<Project>) {
    setProjects((current) =>
      current.map((item) => (item.id === projectId ? { ...item, ...change } : item)),
    )
  }

  function addSource(source: Source) {
    if (project) updateProject({ sources: [...project.sources, source] })
  }

  function openChat(title?: string) {
    if (!project) return
    setChat(title ?? project.chats.at(-1) ?? standalone)
    show('chat')
  }

  function newChat(firstMessage?: string) {
    if (!project) return
    const title = `Project chat ${project.chats.length + 1}`
    if (firstMessage) {
      setLines((current) => ({ ...current, [`${project.id}:${title}`]: [firstMessage] }))
    }
    updateProject({ chats: [...project.chats, title] })
    openChat(title)
  }

  function sendDraft(text: string) {
    if (project) {
      newChat(text)
    } else {
      const title = `Standalone chat ${standaloneChats.length + 1}`
      setStandaloneChats([...standaloneChats, title])
      setLines((current) => ({ ...current, [`standalone:${title}`]: [text] }))
      openStandalone(title)
    }
  }

  function updatePractice(change: Partial<Practice>) {
    if (!project) return
    setPractices((current) => ({
      ...current,
      [project.id]: { ...emptyPractice, ...current[project.id], ...change },
    }))
  }

  function sendPracticeToChat() {
    if (!project) return
    if (!project.chats.includes(practiceChat))
      updateProject({ chats: [...project.chats, practiceChat] })
    openChat(practiceChat)
  }

  const goalAndPath = project && (
    <GoalAndPath key={project.id} project={project} update={updateProject} />
  )
  const sources = project && (
    <ProjectSources key={project.id} project={project} addSource={addSource} />
  )
  const chatList = project && (
    <ul className="w-full" aria-label="Project chats">
      {project.chats.map((title) => (
        <li key={title}>
          <Button
            variant="ghost"
            className={navButtonClass}
            aria-current={view === 'chat' && chat === title ? 'page' : undefined}
            onClick={() => openChat(title)}
          >
            {title}
          </Button>
        </li>
      ))}
    </ul>
  )
  const startFromChat = view === 'standalone' && (
    <Button variant="outline" onClick={(event) => startProject(true, event.currentTarget)}>
      Start Project from this chat
    </Button>
  )

  return (
    <div className="@container/project-variant bg-muted p-3">
      <div className="project-variant-layout">
        <ProjectVariantPicker
          active={variant}
          onChange={(next) => {
            if (next !== variant && ['home', 'details', 'sources'].includes(view)) show('focus')
            if (desktop && next !== variant && view === 'draft') {
              if (project) show('focus')
              else openStandalone()
            }
            onVariantChange(next)
          }}
        />
        <div
          className={`project-stage flex min-h-[calc(100dvh-1.5rem)] min-w-0 flex-col rounded-lg border bg-background text-sm text-foreground wrap-anywhere [&_button[aria-current=page]]:underline [&_button[aria-current=page]]:underline-offset-4 ${desktop ? 'dark overflow-clip' : ''}`}
        >
          {!desktop && (
            <header className={toolbarClass}>
              <strong className="text-lg">Moko</strong>
              <nav className="flex flex-wrap items-center gap-2" aria-label="Workspace">
                <Button variant="outline" onClick={() => openStandalone()}>
                  {originalProject ? 'Original chat' : 'Standalone chat'}
                </Button>
                <Button
                  variant="outline"
                  aria-current={view === 'projects' ? 'page' : undefined}
                  onClick={() => show('projects')}
                >
                  Projects
                </Button>
                {variant === 'chat-header' && view !== 'setup' && (
                  <Button variant="outline" onClick={() => startProject(false)}>
                    Start a Project
                  </Button>
                )}
              </nav>
              <span className="ms-auto text-xs text-muted-foreground">Project prototype</span>
            </header>
          )}

          {showContext && variant !== 'sidebar' && !desktop && (
            <nav className={toolbarClass} aria-label="Current Project">
              <strong>{project.title}</strong>
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  aria-current={view === 'focus' ? 'page' : undefined}
                  onClick={() => show('focus')}
                >
                  Focus
                </Button>
                {variant === 'project-home' ? (
                  <Button
                    variant="outline"
                    aria-current={view === 'home' ? 'page' : undefined}
                    onClick={() => show('home')}
                  >
                    Project home
                  </Button>
                ) : (
                  <Dialog
                    open={menuOpen}
                    onOpenChange={(open) => {
                      if (open) {
                        setDialogPage('menu')
                        menuNavigated.current = false
                      }
                      setMenuOpen(open)
                    }}
                  >
                    <DialogTrigger render={<Button variant="outline" />}>
                      Project menu
                    </DialogTrigger>
                    <DialogContent
                      className="max-h-[calc(100dvh-2rem)] overflow-auto overscroll-contain rounded-xl wrap-anywhere sm:max-w-[600px]"
                      showCloseButton={false}
                      initialFocus={menuTitle}
                      finalFocus={() =>
                        menuNavigated.current ? (main.current?.querySelector('h1') ?? true) : true
                      }
                    >
                      <DialogHeader className="flex-row flex-wrap items-center gap-2">
                        <DialogTitle ref={menuTitle} tabIndex={-1}>
                          {dialogPage === 'menu'
                            ? 'Project menu'
                            : dialogPage === 'details'
                              ? 'Goal & path'
                              : 'Project sources'}
                        </DialogTitle>
                        <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
                      </DialogHeader>
                      {dialogPage === 'menu' ? (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button onClick={() => newChat()}>New Project chat</Button>
                            <Button variant="outline" onClick={() => setDialogPage('details')}>
                              Goal &amp; path
                            </Button>
                            <Button variant="outline" onClick={() => setDialogPage('sources')}>
                              Sources ({project.sources.length})
                            </Button>
                          </div>
                          {chatList}
                        </>
                      ) : (
                        <>
                          <div>
                            <Button variant="outline" onClick={() => setDialogPage('menu')}>
                              Back to Project menu
                            </Button>
                          </div>
                          {dialogPage === 'details' ? goalAndPath : sources}
                        </>
                      )}
                    </DialogContent>
                  </Dialog>
                )}
              </div>
            </nav>
          )}
          {variant === 'chat-header' && view === 'standalone' && (
            <div className={toolbarClass}>
              <strong>Standalone chat</strong>
              <div className="ms-auto">{startFromChat}</div>
            </div>
          )}

          {desktop && view !== 'practice' && (
            <div className="border-b border-sidebar-border bg-secondary p-2 @min-[730px]/project-variant:hidden">
              <Button
                variant="ghost"
                className="rounded-md"
                aria-expanded={desktopNavOpen}
                aria-controls="moko-desktop-navigation"
                onClick={() => setDesktopNavOpen(!desktopNavOpen)}
              >
                <DesktopIcon name="folder" />
                {desktopNavOpen ? 'Hide workspace' : 'Show workspace'}
              </Button>
            </div>
          )}
          <div
            className={
              desktop && view !== 'practice'
                ? 'grid flex-1 grid-cols-1 @min-[730px]/project-variant:grid-cols-[minmax(14rem,20%)_minmax(0,1fr)]'
                : showRail
                  ? 'grid flex-1 grid-cols-1 @min-[730px]/project-variant:grid-cols-[216px_minmax(0,1fr)]'
                  : 'flex-1'
            }
          >
            {desktop && view !== 'practice' && (
              <div
                id="moko-desktop-navigation"
                className={`min-w-0 border-b border-sidebar-border bg-secondary @min-[730px]/project-variant:border-e @min-[730px]/project-variant:border-b-0 ${desktopNavOpen ? '' : 'hidden @min-[730px]/project-variant:block'}`}
              >
                <ProjectDesktopSidebar
                  projects={projects}
                  projectId={projectId}
                  activeChat={view === 'chat' || view === 'standalone' ? chat : null}
                  standaloneChats={detachedChats}
                  create={(trigger) => startProject(false, trigger)}
                  openStandalone={openStandalone}
                  draft={(id) => {
                    setProjectId(id)
                    show('draft')
                  }}
                  openProject={(id, target) => {
                    setProjectId(id)
                    show(target)
                  }}
                  openChat={(id, title) => {
                    setProjectId(id)
                    setChat(title)
                    show('chat')
                  }}
                />
              </div>
            )}
            {showRail && (
              <aside
                className="grid min-w-0 content-start gap-3 border-b border-sidebar-border bg-sidebar p-4 text-sidebar-foreground @min-[730px]/project-variant:border-e @min-[730px]/project-variant:border-b-0"
                aria-label="Project sidebar"
              >
                {showContext ? (
                  <>
                    <strong>{project.title}</strong>
                    <nav aria-label="Project navigation">
                      <Button
                        variant="ghost"
                        className={navButtonClass}
                        aria-current={view === 'focus' ? 'page' : undefined}
                        onClick={() => show('focus')}
                      >
                        Focus
                      </Button>
                      <Button
                        variant="ghost"
                        className={navButtonClass}
                        aria-current={view === 'details' ? 'page' : undefined}
                        onClick={() => show('details')}
                      >
                        Goal & path
                      </Button>
                      <Button
                        variant="ghost"
                        className={navButtonClass}
                        aria-current={view === 'sources' ? 'page' : undefined}
                        onClick={() => show('sources')}
                      >
                        Sources <span>({project.sources.length})</span>
                      </Button>
                    </nav>
                    <div className="grid gap-3">
                      <strong>Chats</strong>
                      {chatList}
                      <div>
                        <Button variant="outline" onClick={() => newChat()}>
                          New Project chat
                        </Button>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <strong>Projects</strong>
                    <Button variant="outline" onClick={() => startProject(false)}>
                      Start a Project
                    </Button>
                    {startFromChat}
                    <Button
                      variant="ghost"
                      className={navButtonClass}
                      onClick={() => {
                        setProjectId(example.id)
                        show('focus')
                      }}
                    >
                      Open example: Stale reads
                    </Button>
                  </>
                )}
              </aside>
            )}

            <main
              ref={main}
              className={`mx-auto w-full min-w-0 max-w-[760px] p-4 sm:p-8 [&_h1]:text-2xl [&_h1]:leading-tight [&_h1]:font-semibold ${desktop && view === 'draft' ? 'flex min-h-[72dvh] flex-col @min-[730px]/project-variant:min-h-[calc(100dvh-1.5rem-2px)]' : ''}`}
            >
              {desktop && view === 'draft' && <DesktopDraft project={project} send={sendDraft} />}
              {desktop &&
                (view === 'chat' || view === 'details' || view === 'sources') &&
                project && (
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-sidebar-border pb-3">
                    <span className="font-medium">{project.title}</span>
                    <Button variant="ghost" className="rounded-md" onClick={() => show('focus')}>
                      <DesktopIcon name="focus" /> Focus
                    </Button>
                  </div>
                )}
              {view === 'projects' && (
                <section className="grid gap-3">
                  <h1 tabIndex={-1}>Projects</h1>
                  <p>
                    Work toward a learning goal across chats, with a shared practice record and
                    sources.
                  </p>
                  {variant === 'project-home' && (
                    <div>
                      <Button onClick={() => startProject(false)}>Start a Project</Button>
                    </div>
                  )}
                  <div className="grid gap-3" aria-label="Project list">
                    {projects.map((item) => (
                      <Card key={item.id} size="sm">
                        <CardHeader>
                          <CardTitle>
                            <h2>
                              {item.title}{' '}
                              {item.example && (
                                <span className="text-xs text-muted-foreground">
                                  · Example Project
                                </span>
                              )}
                            </h2>
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="grid gap-3">
                          <p>{item.goal}</p>
                          <div>
                            <Button
                              variant="outline"
                              onClick={() => {
                                setProjectId(item.id)
                                show('focus')
                              }}
                            >
                              Return to {item.title}
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                </section>
              )}
              {view === 'setup' && (
                <SetupProject
                  fromChat={startedFromChat}
                  onCreate={createProject}
                  onCancel={() => show(returnTo)}
                />
              )}
              {view === 'home' && project && (
                <section className="grid gap-3">
                  <h1 tabIndex={-1}>Project home</h1>
                  <p>{project.goal}</p>
                  <Card size="sm">
                    <CardHeader>
                      <CardTitle>
                        <h2>Chats</h2>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-3">
                      {chatList}
                      <div>
                        <Button onClick={() => newChat()}>New Project chat</Button>
                      </div>
                    </CardContent>
                  </Card>
                  <ProjectDisclosure title="Goal & path">{goalAndPath}</ProjectDisclosure>
                  <ProjectDisclosure title={`Sources (${project.sources.length})`}>
                    {sources}
                  </ProjectDisclosure>
                </section>
              )}
              {view === 'details' && (
                <section className="grid gap-3">
                  <h1 tabIndex={-1}>Goal &amp; path</h1>
                  {goalAndPath}
                </section>
              )}
              {view === 'sources' && (
                <section className="grid gap-3">
                  <h1 tabIndex={-1}>Project sources</h1>
                  {sources}
                </section>
              )}
              {view === 'focus' && project && (
                <FocusReturn
                  project={project}
                  practice={practice}
                  openChat={openChat}
                  openPractice={() => {
                    updatePractice({})
                    show('practice')
                  }}
                />
              )}
              {view === 'practice' && practice && (
                <PracticeEditor
                  practice={practice}
                  update={updatePractice}
                  back={() => show('focus')}
                  sendToChat={sendPracticeToChat}
                />
              )}
              {(view === 'standalone' || view === 'chat') && (
                <div className="grid gap-3">
                  {(variant === 'project-home' || desktop) && startFromChat && (
                    <div>{startFromChat}</div>
                  )}
                  <ProjectConversation
                    title={chat}
                    practice={chat === practiceChat ? practice : undefined}
                    lines={lines[messageKey] ?? []}
                    send={(text) =>
                      setLines((all) => ({
                        ...all,
                        [messageKey]: [...(all[messageKey] ?? []), text],
                      }))
                    }
                    addExcerpt={
                      project?.includedChat === standalone ? () => addSource(chatSource) : undefined
                    }
                    excerptAdded={project?.sources.some(
                      (source) =>
                        source.title === chatSource.title && source.text === chatSource.text,
                    )}
                  />
                </div>
              )}
            </main>
          </div>
          {desktop && (
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogContent
                className="dark max-h-[calc(100dvh-2rem)] overflow-auto overscroll-contain rounded-2xl bg-secondary p-5 text-foreground wrap-anywhere sm:max-w-md motion-reduce:animate-none"
                finalFocus={() =>
                  createTrigger.current?.isConnected
                    ? createTrigger.current
                    : (main.current?.querySelector('h1') ?? true)
                }
              >
                <DialogHeader>
                  <DialogTitle className="text-lg font-semibold">Create Project</DialogTitle>
                </DialogHeader>
                <SetupProject
                  desktop
                  fromChat={startedFromChat}
                  onCreate={(...args) => {
                    createTrigger.current = null
                    createProject(...args)
                  }}
                  onCancel={() => setCreateOpen(false)}
                />
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>
    </div>
  )
}

export { ProjectPrototype }
