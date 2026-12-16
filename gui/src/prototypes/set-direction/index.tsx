import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@moko/ui/components/card'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@moko/ui/components/item'
import { Compass, Route, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { AppShell } from '../../components/app-shell'
import {
  DirectionSection,
  DismissedNote,
  FakeComposer,
  FakeSidebar,
  FlatPath,
  JustPlanChip,
  ProjectIntro,
  PrototypeNext,
  ProposalBody,
  Transcript,
  useProposal,
} from './parts'
import { PROJECT, SCRIPT } from './script'
import type { Turn } from './script'

function useFlow() {
  const [phase, setPhase] = useState<'project' | 'chat' | 'done'>('project')
  const [banner, setBanner] = useState<'shown' | 'dismissed'>('shown')
  const [shown, setShown] = useState(0)
  const [thin, setThin] = useState(false)
  const proposal = useProposal()

  const turns: Turn[] = thin
    ? [
        ...SCRIPT.slice(0, shown),
        {
          kind: 'search',
          text: 'Checked 3 sources',
          sources: ['PySpark 4.3 docs', 'Python docs: itertools'],
        },
        { kind: 'proposal' },
      ]
    : SCRIPT.slice(0, shown)
  const atProposal = turns.at(-1)?.kind === 'proposal'

  const start = (): void => {
    setPhase('chat')
    setShown(1)
  }
  const next = useCallback((): void => setShown((n) => Math.min(n + 1, SCRIPT.length)), [])
  const justPlan = (): void => {
    setShown((n) => Math.max(n, 4))
    setThin(true)
  }
  const accept = (): void => {
    proposal.setState((s) => ({ ...s, accepted: true }))
    setPhase('done')
  }
  const goal = proposal.state.goal === 'used' ? PROJECT.refinedGoal : PROJECT.goal

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.key === 'n' || e.key === 'N') && phase === 'chat' && !atProposal) next()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase, atProposal, next])

  return {
    phase,
    setPhase,
    banner,
    setBanner,
    turns,
    atProposal,
    thin,
    start,
    next,
    justPlan,
    accept,
    proposal,
    goal,
  }
}

type Flow = ReturnType<typeof useFlow>

function ChatTitle({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-title">Setting a direction</p>
      {children}
    </div>
  )
}

function ThreadVariant() {
  const f = useFlow()
  const proposalCard = (): React.ReactNode => (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <p className="flex items-center gap-2 text-ui text-muted-foreground">
        <Route size={14} aria-hidden="true" /> Suggested direction
      </p>
      <ProposalBody thin={f.thin} proposal={f.proposal} onAccept={f.accept} />
    </div>
  )
  return (
    <AppShell
      sidebar={<FakeSidebar />}
      header={undefined}
      footer={
        f.phase === 'chat' ? (
          <FakeComposer chip={f.atProposal ? undefined : <JustPlanChip onClick={f.justPlan} />} />
        ) : undefined
      }
    >
      {f.phase === 'chat' ? (
        <>
          <ChatTitle />
          <Transcript turns={f.turns} renderProposal={proposalCard} />
          <PrototypeNext onNext={f.next} done={f.atProposal} />
        </>
      ) : (
        <>
          <ProjectIntro goal={f.goal} />
          {f.phase === 'done' ? (
            <DirectionSection goal={f.goal} />
          ) : (
            <>
              {f.banner === 'shown' ? (
                <Item variant="outline">
                  <ItemMedia>
                    <Compass size={18} aria-hidden="true" />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle className="text-body">Set a direction for this Project</ItemTitle>
                    <ItemDescription className="text-ui">
                      Tell the tutor what you're aiming for, try 2–4 short problems, and get a
                      suggested set of milestones. Change or drop it any time.
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => f.setBanner('dismissed')}
                    >
                      Not now
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={f.start}>
                      Set a direction
                    </Button>
                  </ItemActions>
                </Item>
              ) : (
                <DismissedNote />
              )}
              <FlatPath />
            </>
          )}
        </>
      )}
    </AppShell>
  )
}

const STAGES = ['Aim', 'What you know', 'Your edge', 'Direction'] as const

function stageOf(f: Flow): number {
  if (f.atProposal) return 3
  const kinds = f.turns.map((t) => t.kind)
  if (kinds.includes('practice') || kinds.includes('check')) return 2
  if (kinds.includes('learner')) return 1
  return 0
}

function RailVariant() {
  const f = useFlow()
  const stage = stageOf(f)
  const panel =
    f.phase === 'chat' && f.atProposal ? (
      <aside className="hidden h-svh w-[440px] shrink-0 flex-col gap-4 overflow-y-auto border-s border-border p-6 lg:flex">
        <p className="text-heading">Suggested direction</p>
        <ProposalBody thin={f.thin} proposal={f.proposal} onAccept={f.accept} />
      </aside>
    ) : undefined
  return (
    <AppShell
      sidebar={<FakeSidebar />}
      header={undefined}
      panel={panel}
      footer={f.phase === 'chat' ? <FakeComposer /> : undefined}
    >
      {f.phase === 'chat' ? (
        <>
          <div className="sticky top-0 z-10 -mx-6 flex flex-col gap-3 border-b border-border bg-background px-6 pb-3">
            <ChatTitle>
              {f.atProposal ? undefined : (
                <Button type="button" size="xs" variant="ghost" onClick={f.justPlan}>
                  Just plan it
                </Button>
              )}
            </ChatTitle>
            <ol className="flex flex-wrap gap-4 text-meta">
              {STAGES.map((s, i) => (
                <li
                  key={s}
                  className={
                    i === stage
                      ? 'text-foreground'
                      : i < stage
                        ? 'text-muted-foreground'
                        : 'text-muted-foreground/50'
                  }
                >
                  {i + 1}. {s}
                </li>
              ))}
            </ol>
          </div>
          <Transcript
            turns={f.turns}
            renderProposal={() => (
              <p className="flex items-center gap-2 text-meta text-muted-foreground">
                <Route size={12} aria-hidden="true" />
                Suggested a direction. It's open on the right.
              </p>
            )}
          />
          <PrototypeNext onNext={f.next} done={f.atProposal} />
        </>
      ) : (
        <>
          <ProjectIntro goal={f.goal} />
          {f.phase === 'done' ? (
            <DirectionSection goal={f.goal} />
          ) : (
            <>
              {f.banner === 'shown' ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-heading">
                      Where is “{PROJECT.goal}” heading?
                    </CardTitle>
                    <CardDescription className="text-ui">
                      Your path was drafted from the goal text alone. Spend a few minutes with the
                      tutor and it can be built around what you already know.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2">
                    <Badge variant="outline">2–3 questions</Badge>
                    <Badge variant="outline">2–4 short problems</Badge>
                    <Badge variant="outline">Milestones you can edit</Badge>
                  </CardContent>
                  <CardFooter className="gap-2">
                    <Button type="button" size="sm" variant="secondary" onClick={f.start}>
                      Set a direction
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => f.setBanner('dismissed')}
                    >
                      Not now
                    </Button>
                  </CardFooter>
                </Card>
              ) : (
                <DismissedNote />
              )}
              <FlatPath />
            </>
          )}
        </>
      )}
    </AppShell>
  )
}

function SheetVariant() {
  const f = useFlow()
  const open = f.phase === 'chat'
  return (
    <>
      <AppShell sidebar={<FakeSidebar />} header={undefined}>
        <ProjectIntro goal={f.goal} />
        {f.phase === 'done' ? (
          <DirectionSection goal={f.goal} />
        ) : (
          <FlatPath>
            {f.banner === 'shown' ? (
              <div className="flex items-center gap-2 rounded-md border border-dashed border-border px-3 py-2">
                <Compass size={14} className="text-muted-foreground" aria-hidden="true" />
                <p className="flex-1 text-ui text-muted-foreground">
                  This path came from your goal text alone.{' '}
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto p-0 text-ui"
                    onClick={f.start}
                  >
                    Set a direction
                  </Button>
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Hide for this Project"
                  onClick={() => f.setBanner('dismissed')}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            ) : (
              <DismissedNote />
            )}
          </FlatPath>
        )}
      </AppShell>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-lg">
            <div className="flex items-center justify-between border-b border-border px-5 py-3">
              <div>
                <p className="text-heading">Setting a direction</p>
                <p className="text-meta text-muted-foreground">
                  Saved as a chat in {PROJECT.title}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Close"
                onClick={() => f.setPhase('project')}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
            <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
              <Transcript
                turns={f.turns}
                renderProposal={() => (
                  <ProposalBody thin={f.thin} proposal={f.proposal} onAccept={f.accept} />
                )}
              />
              <PrototypeNext onNext={f.next} done={f.atProposal} />
            </div>
            <div className="border-t border-border px-5 py-3">
              <FakeComposer
                chip={f.atProposal ? undefined : <JustPlanChip onClick={f.justPlan} />}
              />
            </div>
          </div>
        </div>
      ) : undefined}
    </>
  )
}

const VARIANTS = [
  { name: 'Thread', render: () => <ThreadVariant /> },
  { name: 'Rail', render: () => <RailVariant /> },
  { name: 'Sheet', render: () => <SheetVariant /> },
]

const PICKER_CSS = `
.proto-picker{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:2px;padding:4px;border-radius:999px;background:rgba(10,10,10,.82);-webkit-backdrop-filter:blur(12px) saturate(1.4);backdrop-filter:blur(12px) saturate(1.4);box-shadow:0 0 0 1px rgba(255,255,255,.08) inset,0 8px 24px rgba(0,0,0,.24),0 2px 6px rgba(0,0,0,.12);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:13px;line-height:1;-webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none}
.proto-picker-highlight{position:absolute;top:4px;left:0;height:28px;border-radius:999px;background:rgba(255,255,255,.12)}
.proto-picker[data-ready] .proto-picker-highlight{transition:transform 250ms cubic-bezier(.23,1,.32,1),width 250ms cubic-bezier(.23,1,.32,1)}
@media (prefers-reduced-motion:reduce){.proto-picker[data-ready] .proto-picker-highlight{transition:none}}
.proto-picker-item{position:relative;display:flex;align-items:center;height:28px;padding:0 12px;border:0;border-radius:999px;background:transparent;color:rgba(255,255,255,.55);font:inherit;cursor:pointer;transition:color 150ms ease-out,transform 160ms cubic-bezier(.23,1,.32,1)}
@media (hover:hover) and (pointer:fine){.proto-picker-item:hover{color:rgba(255,255,255,.85)}}
.proto-picker-item:active{transform:scale(.97)}
.proto-picker-item:focus-visible{outline:2px solid rgba(255,255,255,.4);outline-offset:2px}
.proto-picker-item[data-active]{color:#fff}
.proto-picker[data-position='top']{bottom:auto;top:24px}
`

function initialIndex(): number {
  const v = Number.parseInt(new URLSearchParams(location.search).get('v') ?? '', 10)
  return v >= 1 && v <= VARIANTS.length ? v - 1 : 0
}

export function SetDirectionPrototype() {
  const [current, setCurrent] = useState(initialIndex)
  const navRef = useRef<HTMLElement>(null)
  const highlightRef = useRef<HTMLSpanElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [ready, setReady] = useState(false)

  const select = useCallback((i: number): void => {
    if (i < 0 || i >= VARIANTS.length) return
    setCurrent(i)
    const url = new URL(location.href)
    url.searchParams.set('v', String(i + 1))
    history.replaceState(history.state, '', url)
  }, [])

  const moveHighlight = useCallback((): void => {
    const el = itemRefs.current[current]
    const hl = highlightRef.current
    if (!el || !hl) return
    hl.style.width = `${el.offsetWidth}px`
    hl.style.transform = `translateX(${el.offsetLeft}px)`
  }, [current])

  useLayoutEffect(moveHighlight, [moveHighlight])
  useEffect(() => {
    window.addEventListener('resize', moveHighlight)
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)))
    return () => {
      window.removeEventListener('resize', moveHighlight)
      cancelAnimationFrame(id)
    }
  }, [moveHighlight])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const num = Number.parseInt(e.key, 10)
      if (num >= 1 && num <= VARIANTS.length) select(num - 1)
      else if (e.key === 'ArrowRight') select((current + 1) % VARIANTS.length)
      else if (e.key === 'ArrowLeft') select((current - 1 + VARIANTS.length) % VARIANTS.length)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [current, select])

  return (
    <>
      <style>{PICKER_CSS}</style>
      <div key={current}>{VARIANTS[current]?.render()}</div>
      <nav
        ref={navRef}
        className="proto-picker"
        aria-label="Prototype variants"
        data-position="top"
        {...(ready ? { 'data-ready': '' } : {})}
      >
        <span ref={highlightRef} className="proto-picker-highlight" aria-hidden="true" />
        {VARIANTS.map((v, i) => (
          <button
            key={v.name}
            ref={(el) => {
              itemRefs.current[i] = el
            }}
            type="button"
            className="proto-picker-item"
            {...(i === current ? { 'data-active': '', 'aria-current': 'true' as const } : {})}
            onClick={() => select(i)}
          >
            {v.name}
          </button>
        ))}
      </nav>
    </>
  )
}
