import { Alert, AlertDescription, AlertTitle } from '@moko/ui/components/alert'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@moko/ui/components/dialog'
import { Message, MessageContent, MessageGroup, MessageHeader } from '@moko/ui/components/message'
import { NativeSelect, NativeSelectOption } from '@moko/ui/components/native-select'
import { Progress } from '@moko/ui/components/progress'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@moko/ui/components/resizable'
import { Skeleton } from '@moko/ui/components/skeleton'
import { Textarea } from '@moko/ui/components/textarea'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'

import { articles, extendedArticle, resources } from './content'
import {
  ConversationTools,
  initialArchives,
  RecoveryNotices,
  SavedConversations,
} from './conversation-recovery'
import { MermaidDiagram } from './mermaid-diagram'
import {
  changeProgress,
  children,
  completionReason,
  initialProgress,
  isLocked,
  pageById,
  pages,
  previousSibling,
  visit,
  type ProgressState,
} from './model'

export type Scenario =
  | 'normal'
  | 'loading'
  | 'content-error'
  | 'progress-error'
  | 'provider-error'
  | 'starting'
  | 'offline'
  | 'diagram-flowchart'
  | 'diagram-sequence'
  | 'diagram-error'
  | 'diagram-unsupported'
  | 'background-reply'
  | 'history-summarized'
  | 'history-unsaved'
  | 'content-changed'
  | 'context-error'
export interface VariantProps {
  scenario: Scenario
  setScenario: (scenario: Scenario) => void
  longContent: boolean
}
interface Config {
  id: string
  navWidth: number
  chatWidth: number
  collapseBelow: number
  chatCollapsed: boolean
  resizable: boolean
  modes?: boolean
}
type PanelHandle = NonNullable<
  Extract<ComponentProps<typeof ResizablePanel>['panelRef'], { current: unknown }>['current']
>
type Turn = { id: string; role: 'user' | 'assistant'; text: string; attribution?: string }
type Conversation = { messages: Turn[]; draft: string; pending: boolean; interrupted: boolean }
type Mode = 'reading' | 'split' | 'tutoring' | 'custom'
const models: Record<string, string> = {
  anthropic: 'Anthropic · Personal · Claude Sonnet',
  openai: 'OpenAI · Personal · GPT',
}
const emptyConversation = (): Conversation => ({
  messages: [],
  draft: '',
  pending: false,
  interrupted: false,
})

function Icon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    outline: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M9 3v18M13 8h4M13 12h4M13 16h4" />
      </>
    ),
    chat: (
      <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" />
    ),
    check: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    circle: <circle cx="12" cy="12" r="8" />,
    current: (
      <>
        <circle cx="12" cy="12" r="8" />
        <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
      </>
    ),
    lock: (
      <>
        <rect x="5" y="10" width="14" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </>
    ),
    arrow: <path d="m9 5 7 7-7 7" />,
    send: (
      <>
        <path d="m12 19 0-14m-6 6 6-6 6 6" />
      </>
    ),
    book: (
      <>
        <path d="M12 6C9 3 5 3 2 4v15c4-1 7-1 10 2 3-3 6-3 10-2V4c-3-1-7-1-10 2Z" />
        <path d="M12 6v15" />
      </>
    ),
    help: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3h.01" />
      </>
    ),
  }
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? paths.circle}
    </svg>
  )
}

function Notice({
  title,
  children: content,
  error = false,
}: {
  title: string
  children: ReactNode
  error?: boolean
}) {
  return (
    <Alert
      className="workspace-notice"
      variant={error ? 'destructive' : 'default'}
      role={error ? 'alert' : 'status'}
    >
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{content}</AlertDescription>
    </Alert>
  )
}

export function Workspace({
  config,
  scenario,
  setScenario,
  longContent,
}: VariantProps & { config: Config }) {
  const root = useRef<HTMLElement>(null)
  const article = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const chatScroll = useRef<HTMLElement>(null)
  const navHandle = useRef<PanelHandle | null>(null)
  const chatHandle = useRef<PanelHandle | null>(null)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const completions = useRef(new Map<string, () => void>())
  const [selected, setSelected] = useState('caching')
  const [progress, setProgress] = useState<ProgressState>(initialProgress)
  const [lastVisited, setLastVisited] = useState('caching')
  const [expanded, setExpanded] = useState(new Set(['foundations', 'storage', 'databases']))
  const [narrow, setNarrow] = useState(false)
  const [navCollapsed, setNavCollapsed] = useState(Boolean(config.modes))
  const [chatCollapsed, setChatCollapsed] = useState(config.chatCollapsed)
  const [mode, setMode] = useState<Mode>(config.modes ? 'tutoring' : 'custom')
  const [dialog, setDialog] = useState<'home' | 'account' | 'help' | null>(null)
  const [model, setModel] = useState('anthropic')
  const [archives, setArchives] = useState(initialArchives)
  const [announcement, setAnnouncement] = useState(
    'Demo Enrollment · Progress is simulated, not saved to a server.',
  )
  const [pendingWrite, setPendingWrite] = useState<{ id: string; after: ProgressState } | null>(
    null,
  )
  const [conversations, setConversations] = useState<Record<string, Conversation>>({
    caching: {
      ...emptyConversation(),
      messages: [
        {
          id: 'initial-question',
          role: 'user',
          text: 'Does a short TTL mean my data is always fresh?',
        },
        {
          role: 'assistant',
          id: 'initial-answer',
          attribution: models.anthropic,
          text: 'Not quite. The Topic describes TTL as a limit on how long a cached copy can be reused, not a guarantee that it matches the database.\n\nSuppose a price changes just after it is cached. With a 60-second TTL, how long could another reader still see the old price?',
        },
      ],
    },
  })
  const page = pageById(selected)
  const conversation = conversations[selected] ?? emptyConversation()
  const activeTopic = Object.entries(conversations).find(([, value]) => value.pending)?.[0]
  const locked = isLocked(page, progress)
  const reason = completionReason(page, progress)
  const index = pages.findIndex((item) => item.id === selected)
  const completed = pages.filter(
    (item) => !item.section && progress[item.id] === 'completed',
  ).length
  const total = pages.filter((item) => !item.section).length
  const contentUnavailable = scenario === 'loading' || scenario === 'content-error'
  const tutorDisabled =
    page.section ||
    contentUnavailable ||
    scenario === 'offline' ||
    scenario === 'starting' ||
    scenario === 'provider-error' ||
    scenario === 'history-unsaved' ||
    scenario === 'context-error' ||
    Boolean(activeTopic && activeTopic !== selected)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setNarrow(entry.contentRect.width < config.collapseBelow),
    )
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [config.collapseBelow])

  useEffect(() => {
    setNavCollapsed((current) => narrow || (config.modes ? current : false))
  }, [narrow, config.modes])
  useLayoutEffect(() => {
    if (navCollapsed) navHandle.current?.collapse()
    else navHandle.current?.expand()
  }, [navCollapsed])
  useLayoutEffect(() => {
    if (chatCollapsed) chatHandle.current?.collapse()
    else chatHandle.current?.expand()
  }, [chatCollapsed])
  function applyMode(value: Mode) {
    setMode(value)
    setNavCollapsed(narrow || value === 'tutoring')
    setChatCollapsed(value === 'reading')
    if (value !== 'reading') {
      chatHandle.current?.resize(value === 'tutoring' ? 440 : 320)
    }
  }

  useEffect(() => {
    if (contentUnavailable || scenario === 'offline') return
    setProgress((current) => visit(pageById(selected), current))
    setLastVisited(selected)
  }, [selected, contentUnavailable, scenario])

  useLayoutEffect(() => {
    article.current?.scrollTo(0, 0)
    // Initial entry leaves focus in the harness; navigation deliberately moves it to the Topic.
    if (selected !== 'caching' || document.activeElement?.closest('.workspace')) {
      heading.current?.focus({ preventScroll: true })
    }
  }, [selected])

  useEffect(() => {
    if (chatScroll.current) {
      chatScroll.current.dataset.topic = selected
      chatScroll.current.dataset.busy = String(conversation.pending)
      chatScroll.current.dataset.scenario = scenario
      chatScroll.current.scrollTo(
        0,
        conversation.messages.length ? chatScroll.current.scrollHeight : 0,
      )
    }
  }, [selected, conversation.messages.length, conversation.pending, scenario])

  useEffect(() => {
    if (
      scenario !== 'offline' &&
      scenario !== 'starting' &&
      scenario !== 'provider-error' &&
      scenario !== 'history-unsaved'
    )
      return
    for (const timer of timers.current.values()) clearTimeout(timer)
    timers.current.clear()
    completions.current.clear()
    setConversations((current) =>
      Object.fromEntries(
        Object.entries(current).map(([id, value]) => [
          id,
          value.pending ? { ...value, pending: false, interrupted: true } : value,
        ]),
      ),
    )
  }, [scenario])

  useEffect(() => {
    const activeTimers = timers.current
    return () => {
      for (const timer of activeTimers.values()) clearTimeout(timer)
    }
  }, [])

  function openPage(id: string) {
    let ancestor = pageById(id).parent
    const nextExpanded = new Set(expanded)
    while (ancestor) {
      nextExpanded.add(ancestor)
      ancestor = pageById(ancestor).parent
    }
    setExpanded(nextExpanded)
    setSelected(id)
  }

  function showTutor() {
    setChatCollapsed(false)
    setMode('custom')
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLTextAreaElement>('#message')?.focus(),
    )
  }

  function updateConversation(id: string, update: (value: Conversation) => Conversation) {
    setConversations((current) => ({
      ...current,
      [id]: update(current[id] ?? emptyConversation()),
    }))
  }

  function sendMessage(text: string, retry = false) {
    if (!text.trim() || activeTopic || tutorDisabled) return
    const id = selected
    const attribution = models[model]
    updateConversation(id, (value) => ({
      ...value,
      pending: true,
      interrupted: false,
      draft: '',
      messages: retry
        ? value.messages
        : [...value.messages, { id: crypto.randomUUID(), role: 'user', text: text.trim() }],
    }))
    const completeReply = () => {
      clearTimeout(timers.current.get(id))
      const topic = pageById(id).title
      const answer = /hint/i.test(text)
        ? `For ${topic}, start by naming the source of truth. Which part of the system could still hold an older copy? Follow one request before choosing a solution.`
        : /practice/i.test(text)
          ? `Try this ${topic} scenario: a write succeeds, but a reader immediately sees an older value. Describe one possible cause and one observable guarantee you would ask the product to define.`
          : `Let’s connect that to ${topic}. Describe what one reader observes before and after a change. Which guarantee comes from the design, and which one are we only assuming?\n\nThis is a simulated review prompt, not an answer from a live provider.`
      updateConversation(id, (value) => ({
        ...value,
        pending: false,
        messages: [
          ...value.messages,
          { id: crypto.randomUUID(), role: 'assistant', text: answer, attribution },
        ],
      }))
      timers.current.delete(id)
      completions.current.delete(id)
    }
    const timer = setTimeout(completeReply, scenario === 'background-reply' ? 60_000 : 1100)
    timers.current.set(id, timer)
    completions.current.set(id, completeReply)
  }

  function stopTopicReply(id: string) {
    clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    completions.current.delete(id)
    updateConversation(id, (value) => ({ ...value, pending: false, interrupted: true }))
  }

  function deleteHistory(scope: 'topic' | 'all') {
    const ids = scope === 'all' ? Object.keys(conversations) : [selected]
    for (const id of ids) {
      clearTimeout(timers.current.get(id))
      timers.current.delete(id)
      completions.current.delete(id)
    }
    setConversations((current) =>
      scope === 'all' ? {} : { ...current, [selected]: emptyConversation() },
    )
    if (scope === 'all') setArchives([])
    setAnnouncement(
      'Selected demo history and summaries deleted. Progress and Enrollment are unchanged; provider records and backups are not erased.',
    )
  }

  function saveProgress() {
    if (locked || page.section || contentUnavailable || scenario === 'offline') return
    const after = changeProgress(page, progress)
    if (scenario === 'progress-error') {
      setPendingWrite({ id: selected, after })
      return
    }
    setProgress(after)
    setAnnouncement(
      after[selected] === 'completed'
        ? `${page.title} completed. You stay on this page; the next eligible Topic is now unlocked.`
        : `${page.title} returned to in progress. Following Topics may re-lock; their saved Progress is retained.`,
    )
  }

  function renderOutline(parent: string | null = null): ReactNode {
    return (
      <ul>
        {children(parent).map((item) => {
          const nested = children(item.id)
          const itemLocked = isLocked(item, progress)
          const state = progress[item.id] ?? 'not started'
          return (
            <li key={item.id}>
              <div
                className={`outline-row ${item.section ? 'section-row' : ''} ${selected === item.id ? 'selected' : ''}`}
              >
                {nested.length > 0 && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`${expanded.has(item.id) ? 'Collapse' : 'Expand'} ${item.title}`}
                    aria-expanded={expanded.has(item.id)}
                    onClick={() => {
                      const next = new Set(expanded)
                      if (next.has(item.id)) next.delete(item.id)
                      else next.add(item.id)
                      setExpanded(next)
                    }}
                    className={`disclosure ${expanded.has(item.id) ? 'expanded' : ''}`}
                  >
                    <Icon name="arrow" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  className="topic-link"
                  aria-current={selected === item.id ? 'page' : undefined}
                  aria-label={`${item.title}${item.section ? ', section' : `, ${itemLocked ? 'Locked, ' : ''}${state}`}`}
                  onClick={() => openPage(item.id)}
                >
                  {!item.section && (
                    <span className={`topic-symbol ${state === 'completed' ? 'is-completed' : ''}`}>
                      <Icon
                        name={
                          itemLocked
                            ? 'lock'
                            : state === 'completed'
                              ? 'check'
                              : state === 'in progress'
                                ? 'current'
                                : 'circle'
                        }
                      />
                    </span>
                  )}
                  <span>{item.title}</span>
                </Button>
              </div>
              {nested.length > 0 && expanded.has(item.id) && renderOutline(item.id)}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <main
      ref={root}
      className={`workspace variant-${config.id}`}
      data-variant={config.id}
      aria-label="Learning workspace"
    >
      <a className="skip-link" href="#topic-title">
        Skip to Topic content
      </a>
      <a
        className="skip-link"
        href="#tutor-toggle"
        onClick={(event) => {
          event.preventDefault()
          showTutor()
        }}
      >
        Skip to tutor
      </a>
      <header className="workspace-header">
        <div className="workspace-brand">
          <span className="brand-mark">m</span>
          <strong>moko</strong>
          <span className="header-divider" />
          <Button variant="ghost" size="sm" onClick={() => setDialog('home')}>
            Roadmaps
          </Button>
          <span className="breadcrumb-slash">/</span>
          <span>System design</span>
        </div>
        {config.modes && (
          <fieldset className="mode-picker" aria-label="Workspace layout">
            {(['reading', 'split', 'tutoring'] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant={mode === value ? 'secondary' : 'ghost'}
                aria-pressed={mode === value}
                onClick={() => applyMode(value)}
              >
                {value[0].toUpperCase() + value.slice(1)}
              </Button>
            ))}
          </fieldset>
        )}
        <div className="header-actions">
          <Badge variant="outline">Prototype</Badge>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Keyboard and layout help"
            onClick={() => setDialog('help')}
          >
            <Icon name="help" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setDialog('account')}>
            <span className="account-avatar">AL</span>
            <span className="account-name">Alex · GitHub</span>
          </Button>
        </div>
      </header>
      {activeTopic && (
        <section className="active-turn-banner" aria-label="Active reply">
          <output>Reply in progress · {pageById(activeTopic).title}</output>
          <span>Other Topics stay readable; only one reply runs at a time.</span>
          {activeTopic !== selected && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                openPage(activeTopic)
                setChatCollapsed(false)
              }}
            >
              Return to {pageById(activeTopic).title}
            </Button>
          )}
          <Button variant="outline" size="xs" onClick={() => stopTopicReply(activeTopic)}>
            Stop active reply
          </Button>
          {scenario === 'background-reply' && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => completions.current.get(activeTopic)?.()}
            >
              Finish demo reply
            </Button>
          )}
        </section>
      )}
      {scenario === 'offline' && (
        <div className="connection-banner" role="alert">
          Disconnected · loaded content stays readable. Progress and tutoring are paused.{' '}
          <Button size="xs" variant="outline" onClick={() => setScenario('normal')}>
            Reconnect demo
          </Button>
        </div>
      )}
      <ResizablePanelGroup
        className="pane-group"
        orientation="horizontal"
        onKeyDown={(event) => {
          if ((event.target as HTMLElement).getAttribute('role') === 'separator')
            event.stopPropagation()
        }}
      >
        <ResizablePanel
          id="outline-panel"
          panelRef={navHandle}
          defaultSize={config.modes ? 48 : config.navWidth}
          minSize={180}
          maxSize={300}
          collapsible
          collapsedSize={48}
          groupResizeBehavior="preserve-pixel-size"
          onResize={(size) => setNavCollapsed(size.inPixels < 90)}
        >
          <aside
            className={`outline-pane ${navCollapsed ? 'is-collapsed' : ''}`}
            aria-label="Roadmap outline"
          >
            <div className="pane-heading">
              {!navCollapsed && <h2>YOUR ROADMAP</h2>}
              <Button
                id="outline-toggle"
                variant="ghost"
                size="icon-sm"
                aria-label={navCollapsed ? 'Expand outline' : 'Collapse outline'}
                aria-expanded={!navCollapsed}
                aria-controls="outline-content"
                onClick={() => {
                  setNavCollapsed(!navCollapsed)
                  setMode('custom')
                }}
              >
                <Icon name="outline" />
              </Button>
            </div>
            {navCollapsed ? (
              <span className="rail-label" aria-hidden="true">
                Outline
              </span>
            ) : (
              <div id="outline-content" className="outline-content">
                <div className="roadmap-summary">
                  <h3>System design</h3>
                  <p>
                    {completed === total
                      ? 'Roadmap completed'
                      : `${completed} of ${total} Topics completed`}
                  </p>
                  <Progress value={(completed / total) * 100} aria-label="Roadmap completion" />
                </div>
                <nav className="outline-tree" aria-label="Topics">
                  {renderOutline()}
                </nav>
                <div className="outline-legend">
                  <Icon name="lock" />
                  <p>
                    Locked means read ahead.
                    <br />
                    Progress waits until unlocked.
                  </p>
                </div>
              </div>
            )}
          </aside>
        </ResizablePanel>
        {config.resizable && (
          <ResizableHandle className="workspace-divider" withHandle aria-label="Resize outline" />
        )}
        <ResizablePanel id="reading-panel" minSize={340}>
          <section className="reading-pane" ref={article} tabIndex={-1} aria-label="Topic content">
            <div className="article-inner">
              <div className="article-eyebrow">
                <Icon name="book" />
                <span>SYSTEM DESIGN</span>
                <span>/</span>
                <span>{page.section ? 'SECTION' : 'TOPIC'}</span>
              </div>
              <div className="article-title-row">
                <h1 id="topic-title" tabIndex={-1} ref={heading}>
                  {page.title}
                </h1>
                {!page.section && (
                  <Badge variant="outline">
                    {locked ? 'Locked' : (progress[selected] ?? 'Not started')}
                  </Badge>
                )}
              </div>
              <p className="reading-meta">
                {page.section
                  ? 'A place to orient yourself'
                  : 'A thoughtful read · with Resources and guided practice'}
              </p>
              {locked && (
                <Notice title="Read ahead. Your Progress waits.">
                  Complete {previousSibling(page).title} to unlock Progress controls.{' '}
                  {progress[selected] && `Saved Progress: ${progress[selected]}. `}
                  <Button
                    variant="link"
                    size="xs"
                    onClick={() => openPage(previousSibling(page).id)}
                  >
                    Go to {previousSibling(page).title}
                  </Button>
                </Notice>
              )}
              {scenario === 'loading' ? (
                <output className="content-state" aria-label="Loading Topic content">
                  <p>Loading Topic content…</p>
                  <Skeleton className="h-5 w-4/5" />
                  <Skeleton className="h-5 w-full" />
                  <Skeleton className="h-5 w-3/4" />
                  <Button variant="outline" onClick={() => setScenario('normal')}>
                    Finish demo loading
                  </Button>
                </output>
              ) : scenario === 'content-error' ? (
                <Notice title="This Topic could not be loaded" error>
                  This is a failed request, not an empty Topic. Your last successfully loaded page
                  is unchanged.
                  <div>
                    <Button variant="outline" onClick={() => setScenario('normal')}>
                      Retry content
                    </Button>
                  </div>
                </Notice>
              ) : (
                <>
                  <article
                    className="article-prose"
                    dangerouslySetInnerHTML={{
                      __html: articles[selected] + (longContent ? extendedArticle : ''),
                    }}
                  />
                  {!page.section && (
                    <>
                      <section className="resources" aria-label="Resources">
                        <h2>Keep exploring</h2>
                        <a href={resources[selected].href} target="_blank" rel="noreferrer">
                          {resources[selected].label} <span aria-hidden="true">↗</span>
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                        <Button variant="link" size="sm" onClick={showTutor}>
                          Talk through this Topic <Icon name="chat" />
                        </Button>
                      </section>
                      <div className="progress-box">
                        <div>
                          <strong>
                            {progress[selected] === 'completed'
                              ? 'A good place to revisit.'
                              : 'Ready to make it yours?'}
                          </strong>
                          <p id="progress-reason">
                            {scenario === 'offline'
                              ? 'Reconnect before changing Progress.'
                              : reason ||
                                (progress[selected] === 'completed'
                                  ? 'Undo may re-lock following Topics; their saved Progress stays.'
                                  : 'Mark completed when you understand the ideas. No automatic advance.')}
                          </p>
                        </div>
                        <Button
                          aria-describedby="progress-reason"
                          disabled={
                            locked ||
                            (Boolean(reason) && progress[selected] !== 'completed') ||
                            scenario === 'offline'
                          }
                          onClick={saveProgress}
                        >
                          {progress[selected] === 'completed'
                            ? 'Undo completion'
                            : 'Mark completed'}
                        </Button>
                      </div>
                    </>
                  )}
                  {pendingWrite?.id === selected && (
                    <Notice title="Progress not saved" error>
                      Your confirmed Progress has not changed. Nothing will retry automatically.
                      <div>
                        <Button
                          variant="outline"
                          disabled={
                            scenario === 'offline' ||
                            locked ||
                            (pendingWrite.after[selected] === 'completed' && Boolean(reason))
                          }
                          onClick={() => {
                            setProgress((current) => ({
                              ...current,
                              [pendingWrite.id]: pendingWrite.after[pendingWrite.id],
                            }))
                            setPendingWrite(null)
                            setScenario('normal')
                            setAnnouncement(`${page.title}: Progress saved after explicit retry.`)
                          }}
                        >
                          Retry Progress save
                        </Button>
                        <Button variant="ghost" onClick={() => setPendingWrite(null)}>
                          Discard unsaved change
                        </Button>
                      </div>
                    </Notice>
                  )}
                </>
              )}
              <nav className="article-pagination" aria-label="Roadmap page navigation">
                <Button
                  variant="ghost"
                  disabled={index === 0}
                  onClick={() => openPage(pages[index - 1].id)}
                >
                  ← Previous
                </Button>
                <span>
                  {index + 1} / {pages.length} pages
                </span>
                <Button
                  variant="ghost"
                  disabled={index === pages.length - 1}
                  onClick={() => openPage(pages[index + 1].id)}
                >
                  Next →
                </Button>
              </nav>
            </div>
          </section>
        </ResizablePanel>
        {config.resizable && (
          <ResizableHandle className="workspace-divider" withHandle aria-label="Resize tutor" />
        )}
        <ResizablePanel
          id="tutor-panel"
          panelRef={chatHandle}
          defaultSize={config.chatCollapsed ? 48 : config.chatWidth}
          minSize={280}
          maxSize={520}
          collapsible
          collapsedSize={48}
          groupResizeBehavior="preserve-pixel-size"
          onResize={(size) => setChatCollapsed(size.inPixels < 90)}
        >
          <aside
            className={`tutor-pane ${chatCollapsed ? 'is-collapsed' : ''}`}
            aria-label="Topic tutor"
          >
            <div className="pane-heading">
              {!chatCollapsed && (
                <div className="tutor-title">
                  <Icon name="chat" />
                  <h2>Topic tutor</h2>
                </div>
              )}
              <Button
                id="tutor-toggle"
                variant="ghost"
                size="icon-sm"
                aria-label={chatCollapsed ? 'Expand tutor' : 'Collapse tutor'}
                aria-expanded={!chatCollapsed}
                aria-controls="tutor-content"
                onClick={() => {
                  setChatCollapsed(!chatCollapsed)
                  setMode('custom')
                }}
              >
                <Icon name="chat" />
              </Button>
            </div>
            {chatCollapsed ? (
              <span className="rail-label" aria-hidden="true">
                Topic tutor
              </span>
            ) : (
              <div id="tutor-content" className="tutor-content">
                <div className="grounding-card">
                  <span className="eyebrow">READING WITH YOU</span>
                  <strong>{page.title}</strong>
                  <span>
                    {page.section
                      ? 'Section · choose a Topic to chat'
                      : `Topic chat · ${selected}-demo`}
                  </span>
                </div>
                <div className="provider-control">
                  <label htmlFor="active-model">Provider · account · model</label>
                  <NativeSelect
                    id="active-model"
                    value={model}
                    disabled={conversation.pending}
                    onChange={(event) => {
                      setModel(event.target.value)
                      setAnnouncement(
                        'Model changed for the next simulated reply. Earlier messages keep their attribution; real compatibility remains undecided.',
                      )
                    }}
                  >
                    {Object.entries(models).map(([value, label]) => (
                      <NativeSelectOption key={value} value={value}>
                        {label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <span>Simulated provider · not connected</span>
                </div>
                {!page.section && (
                  <ConversationTools
                    topic={page.title}
                    unsaved={scenario === 'history-unsaved'}
                    onDelete={deleteHistory}
                  />
                )}
                <section
                  className="chat-scroll"
                  ref={chatScroll}
                  tabIndex={0}
                  aria-label={`Conversation for ${page.title}`}
                >
                  {page.section ? (
                    <div className="chat-empty">
                      <Icon name="book" />
                      <h3>Start with a Topic</h3>
                      <p>Sections organize your reading. Select a Topic to see its conversation.</p>
                      <Button variant="outline" onClick={() => openPage(children(page.id)[0].id)}>
                        Open first Topic
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="conversation-notice">
                        Memory-only preview · release history is local only
                      </div>
                      {conversation.messages.length === 0 && (
                        <div className="chat-empty">
                          <Icon name="chat" />
                          <h3>A little help, right here.</h3>
                          <p>
                            Ask about {page.title}, work through an example, or start with a hint.
                          </p>
                        </div>
                      )}
                      <MessageGroup>
                        {conversation.messages.map((turn) => (
                          <Message key={turn.id} align={turn.role === 'user' ? 'end' : 'start'}>
                            <MessageContent>
                              <MessageHeader>
                                {turn.role === 'user' ? 'You' : 'Moko · simulated tutor'}
                              </MessageHeader>
                              <div className={`turn-text ${turn.role}`}>{turn.text}</div>
                              {turn.attribution && (
                                <div className="turn-attribution">{turn.attribution}</div>
                              )}
                            </MessageContent>
                          </Message>
                        ))}
                      </MessageGroup>
                      {scenario.startsWith('diagram-') && (
                        <div className="diagram-turn">
                          <span className="diagram-turn-label">
                            Moko · rendered diagram fixture
                          </span>
                          <MermaidDiagram
                            key={scenario}
                            kind={
                              scenario === 'diagram-sequence'
                                ? 'sequence'
                                : scenario === 'diagram-unsupported'
                                  ? 'unsupported'
                                  : 'flowchart'
                            }
                            forceFailure={scenario === 'diagram-error'}
                          />
                        </div>
                      )}
                      <RecoveryNotices
                        scenario={scenario}
                        onRecover={() => {
                          setScenario('normal')
                          setAnnouncement(
                            'Explicit demo recovery completed; no provider request was replayed.',
                          )
                        }}
                      />
                      {scenario === 'background-reply' && !activeTopic && (
                        <Notice title="Try navigating during a reply">
                          Send a message, then open another Topic. The reply continues under its
                          original Topic; Return, Stop, and Finish demo reply remain available above
                          the panes.
                        </Notice>
                      )}
                      {conversation.pending && (
                        <output className="reply-status">Preparing a simulated reply…</output>
                      )}
                      {conversation.interrupted && (
                        <Notice title="Response interrupted">
                          Your message is still visible. Nothing was resent.
                          <div>
                            <Button
                              variant="outline"
                              disabled={tutorDisabled}
                              onClick={() =>
                                sendMessage(
                                  conversation.messages
                                    .toReversed()
                                    .find((turn) => turn.role === 'user')?.text ??
                                    'Explain this Topic',
                                  true,
                                )
                              }
                            >
                              Retry reply explicitly
                            </Button>
                          </div>
                        </Notice>
                      )}
                      {scenario === 'provider-error' && (
                        <Notice title="Provider request failed" error>
                          Your conversation and draft remain visible. Retry is explicit, never
                          automatic.
                          <div>
                            <Button variant="outline" onClick={() => setScenario('normal')}>
                              Retry provider connection
                            </Button>
                          </div>
                        </Notice>
                      )}
                      {scenario === 'starting' && (
                        <Notice title="Starting local harness">
                          Tutoring is not ready yet. The release contract requires a recoverable
                          timeout after 30 seconds.
                          <div>
                            <Button variant="outline" onClick={() => setScenario('normal')}>
                              Simulate readiness
                            </Button>
                          </div>
                        </Notice>
                      )}
                    </>
                  )}
                </section>
                <div className="composer">
                  <div className="prompt-chips">
                    {['Explain', 'Give a hint', 'Practice'].map((prompt) => (
                      <Button
                        key={prompt}
                        variant="outline"
                        size="xs"
                        disabled={tutorDisabled || conversation.pending}
                        onClick={() => sendMessage(`${prompt}: ${page.title}`)}
                      >
                        {prompt}
                      </Button>
                    ))}
                  </div>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      sendMessage(conversation.draft)
                    }}
                  >
                    <label htmlFor="message" className="sr-only">
                      Message about {page.title}
                    </label>
                    <Textarea
                      id="message"
                      placeholder={
                        page.section
                          ? 'Select a Topic first'
                          : `Ask about ${page.title.toLowerCase()}…`
                      }
                      value={conversation.draft}
                      disabled={page.section}
                      onChange={(event) =>
                        updateConversation(selected, (value) => ({
                          ...value,
                          draft: event.target.value,
                        }))
                      }
                      onKeyDown={(event) => {
                        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                          event.preventDefault()
                          sendMessage(conversation.draft)
                        }
                      }}
                    />
                    <div className="composer-footer">
                      <span>
                        {conversation.pending
                          ? 'No provider call is being made'
                          : '⌘ / Ctrl + Enter to send'}
                      </span>
                      {conversation.pending ? (
                        <Button
                          size="sm"
                          type="button"
                          variant="outline"
                          onClick={() => stopTopicReply(selected)}
                        >
                          Stop reply
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          type="submit"
                          disabled={tutorDisabled || !conversation.draft.trim()}
                          aria-label="Send message"
                        >
                          <Icon name="send" />
                        </Button>
                      )}
                    </div>
                  </form>
                  <p>For understanding, not automatic Topic completion.</p>
                </div>
              </div>
            )}
          </aside>
        </ResizablePanel>
      </ResizablePanelGroup>
      <output className="workspace-status">
        <span className="status-dot" />
        {announcement}
      </output>
      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null)
        }}
      >
        <DialogContent className={dialog === 'home' ? 'home-dialog' : undefined}>
          <DialogTitle>
            {dialog === 'home'
              ? 'Roadmaps & saved conversations'
              : dialog === 'account'
                ? 'Two different identities'
                : 'Find your way around'}
          </DialogTitle>
          <DialogDescription>
            {dialog === 'home'
              ? 'A small home preview, not another design exploration.'
              : dialog === 'account'
                ? 'GitHub sign-in to Moko is separate from provider access.'
                : 'Keyboard, pane behavior, and prototype boundaries.'}
          </DialogDescription>
          {dialog === 'home' ? (
            <div className="home-preview">
              <Badge variant="secondary">Started roadmap</Badge>
              <h3>System design</h3>
              <p>
                {completed} of {total} Topics completed
              </p>
              <p>
                Continue restores the last successfully loaded page:{' '}
                <strong>{pageById(lastVisited).title}</strong>. It does not restore scroll position.
              </p>
              <Button
                onClick={() => {
                  openPage(lastVisited)
                  article.current?.scrollTo(0, 0)
                  setDialog(null)
                }}
              >
                Continue
              </Button>
              <SavedConversations
                archives={archives}
                onDelete={(id) => {
                  setArchives((current) => current.filter((item) => item.id !== id))
                  setAnnouncement(
                    'Read-only saved demo conversation deleted. Progress and Enrollment are unchanged.',
                  )
                }}
              />
            </div>
          ) : dialog === 'account' ? (
            <div className="dialog-copy">
              <p>
                <strong>Moko learner:</strong> Alex · GitHub · simulated
              </p>
              <p>
                <strong>Tutor provider:</strong> {models[model]} · simulated
              </p>
              <p>
                No authentication, credentials, or real provider connections are used here. Account
                custody and model compatibility belong to separate decisions.
              </p>
            </div>
          ) : (
            <div className="dialog-copy">
              <p>
                <strong>Tab / Shift+Tab:</strong> reach all controls. Enter or Space activates
                buttons. Escape closes this dialog.
              </p>
              <p>
                <strong>Balanced dividers:</strong> drag, or focus one and use the arrow keys. Arrow
                keys on a divider resize it; they do not change variants.
              </p>
              <p>
                <strong>Variant picker:</strong> 1–3 or ← / →; R resets the current demo. Shortcuts
                ignore text fields and dialogs.
              </p>
              <p>
                <strong>Reading:</strong> each pane scrolls independently. Topic navigation resets
                article scroll. Locked Topics stay readable; completion never auto-advances.
              </p>
              <p>
                <strong>Accepted Balanced layout:</strong> minimum window 1024×720; below 1100px
                workspace width the outline initially collapses. Manual reopening is allowed.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </main>
  )
}
