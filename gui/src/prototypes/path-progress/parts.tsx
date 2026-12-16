import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Checkbox } from '@moko/ui/components/checkbox'
import { SectionHeader } from '@moko/ui/components/section-header'
import {
  BookOpen,
  CornerDownRight,
  FlaskConical,
  Folder,
  GitMerge,
  Hammer,
  Link2,
  MessageSquare,
  PenLine,
  Play,
  Split,
} from 'lucide-react'
import type { ReactNode } from 'react'

import { MILESTONES, LAPSED, PROJECT, byId, short } from './data'
import type { Derived, Milestone, PathState, Status, Step } from './data'

export function FakeSidebar() {
  return (
    <div className="flex h-full flex-col gap-4 p-3 text-ui">
      <p className="px-2 text-meta text-muted-foreground">PROTOTYPE · fixtures only</p>
      <div className="flex flex-col gap-1">
        <p className="px-2 text-overline text-muted-foreground">Projects</p>
        {['Python', 'Rust CLI', 'Statistics'].map((name, i) => (
          <div
            key={name}
            className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${i === 0 ? 'bg-sidebar-accent' : 'text-muted-foreground'}`}
          >
            <Folder size={14} aria-hidden="true" />
            {name}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        <p className="px-2 text-overline text-muted-foreground">Chats</p>
        {['Setting a direction', 'Generators vs lists'].map((name) => (
          <div key={name} className="flex items-center gap-2 px-2 py-1.5 text-muted-foreground">
            <MessageSquare size={14} aria-hidden="true" />
            {name}
          </div>
        ))}
      </div>
    </div>
  )
}

export function ProjectIntro({ onTeaching }: { onTeaching: () => void }) {
  return (
    <section aria-label="Project" className="flex flex-col items-start gap-3">
      <p className="text-display text-balance">{PROJECT.title}</p>
      <p className="text-body text-muted-foreground">{PROJECT.goal}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="button" size="sm" variant="ghost">
          New chat
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onTeaching}>
          Teaching panel
        </Button>
      </div>
    </section>
  )
}

export function DirectionHeader({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <SectionHeader
        as="p"
        title="Direction"
        action={
          <Button type="button" variant="ghost" size="xs">
            Edit
          </Button>
        }
      />
      {compact ? undefined : (
        <p className="text-meta text-muted-foreground">Toward: {PROJECT.goal}</p>
      )}
    </div>
  )
}

export function statusLabel(m: Milestone, d: Derived): string {
  switch (d.status) {
    case 'shown':
      return 'Shown'
    case 'moved-on':
      return 'Moved on'
    case 'disagree':
      return 'Moved on, not shown yet'
    case 'suggested':
      return 'Suggested next'
    case 'available':
      return 'Available'
    case 'later':
      return `After ${m.requires.map(short).join(' and ')}`
  }
}

export function StatusBadge({ m, d }: { m: Milestone; d: Derived }) {
  const tone: Record<Status, string> = {
    shown: 'text-foreground',
    'moved-on': 'text-muted-foreground',
    disagree: 'text-muted-foreground border-dashed',
    suggested: 'border-primary text-primary',
    available: 'text-muted-foreground',
    later: 'text-muted-foreground border-dashed',
  }
  return (
    <Badge variant="outline" className={tone[d.status]}>
      {statusLabel(m, d)}
    </Badge>
  )
}

const join = (xs: string[]): string =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`

export function TagLine({ d }: { d: Derived }) {
  if (d.demonstrated.length === 0 && d.missing.length === 0) return
  if (d.missing.length === 0)
    return <p className="text-meta text-muted-foreground">Shown on {join(d.demonstrated)}</p>
  if (d.demonstrated.length === 0)
    return <p className="text-meta text-muted-foreground">Covers {join(d.missing)}</p>
  return (
    <p className="text-meta text-muted-foreground">
      Shown on {join(d.demonstrated)}. Not yet: {join(d.missing)}
    </p>
  )
}

export function LapseLines({ m }: { m: Milestone }) {
  const lines = m.conceptTags.flatMap((t) => (LAPSED[t] ? [LAPSED[t]] : []))
  return lines.map((l) => (
    <p key={l} className="text-meta text-muted-foreground italic">
      {l}
    </p>
  ))
}

export function DisagreeLine({ d, s }: { d: Derived; s: PathState }) {
  if (d.status !== 'disagree') return
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-dashed border-border px-3 py-2">
      <p className="flex-1 text-meta text-muted-foreground">
        You moved on from this. No solved attempts on {join(d.missing)} yet.
      </p>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={() => s.say(`Opens a chat with one problem on ${d.missing[0]}`)}
      >
        Try one problem
      </Button>
    </div>
  )
}

const STEP_ICON: Record<Step['kind'], ReactNode> = {
  practice: <FlaskConical size={14} aria-hidden="true" />,
  read: <BookOpen size={14} aria-hidden="true" />,
  build: <Hammer size={14} aria-hidden="true" />,
  design: <PenLine size={14} aria-hidden="true" />,
}
const STEP_NAME: Record<Step['kind'], string> = {
  practice: 'Practice',
  read: 'Read',
  build: 'Build',
  design: 'Design',
}

export function StepList({ m, s, dense = false }: { m: Milestone; s: PathState; dense?: boolean }) {
  if (!m.steps)
    return (
      <p className="text-meta text-muted-foreground">
        Steps arrive as a Path revision once this is the suggested next.
      </p>
    )
  return (
    <ul className="flex flex-col gap-1">
      {m.steps.map((st) => {
        const state = s.stepState(st)
        const tickable = st.kind === 'read' || st.kind === 'design'
        return (
          <li
            key={st.id}
            className="flex items-start gap-2 rounded-md px-1 py-1 text-ui hover:bg-muted/50"
          >
            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground">
              {tickable ? (
                <Checkbox
                  checked={state === 'ticked'}
                  onCheckedChange={() => s.toggleTick(st.id)}
                  aria-label={`Mark "${st.text}" done`}
                />
              ) : (
                STEP_ICON[st.kind]
              )}
            </span>
            <button
              type="button"
              className="flex min-w-0 flex-1 cursor-pointer flex-col items-start text-start"
              onClick={() => s.say(`Opens ${STEP_NAME[st.kind]}: ${st.text}`)}
            >
              <span className={state === 'ticked' ? 'text-muted-foreground' : undefined}>
                {st.text}
              </span>
              {dense ? undefined : (
                <span className="text-meta text-muted-foreground">
                  {STEP_NAME[st.kind]}
                  {st.stage ? ` · ${st.stage}` : ''}
                  {state === 'solved' ? ' · solved' : state === 'attempted' ? ' · attempted' : ''}
                </span>
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function ContinueButton({ s, size = 'sm' }: { s: PathState; size?: 'sm' | 'xs' }) {
  const step = s.firstUntouched()
  return (
    <Button
      type="button"
      variant="secondary"
      size={size}
      onClick={() =>
        s.say(step ? `Opens ${STEP_NAME[step.kind]}: ${step.text}` : 'Asks the tutor for steps')
      }
    >
      <Play aria-hidden="true" />
      Continue
    </Button>
  )
}

export function MilestoneActions({ m, d, s }: { m: Milestone; d: Derived; s: PathState }) {
  return (
    <div className="flex flex-wrap gap-1">
      {d.shown ? undefined : (
        <Button type="button" variant="ghost" size="xs" onClick={() => s.toggleMovedOn(m.id)}>
          {d.movedOn ? 'Undo moved on' : "I've moved on"}
        </Button>
      )}
      {d.status === 'available' || d.status === 'later' ? (
        <Button type="button" variant="ghost" size="xs" onClick={() => s.setSuggested(m.id)}>
          Make this next
        </Button>
      ) : undefined}
      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={() => s.say('Shows the brief behind this milestone')}
      >
        Why is this here?
      </Button>
    </div>
  )
}

export function Relations({ m }: { m: Milestone }) {
  const leads = MILESTONES.filter((x) => x.requires.includes(m.id))
  return (
    <>
      {m.requires.length > 0 ? (
        <p className="flex items-center gap-1 text-meta text-muted-foreground">
          {m.requires.length > 1 ? (
            <GitMerge size={12} aria-hidden="true" />
          ) : (
            <CornerDownRight size={12} aria-hidden="true" />
          )}
          Builds on {join(m.requires.map(short))}
        </p>
      ) : undefined}
      {leads.length > 1 ? (
        <p className="flex items-center gap-1 text-meta text-muted-foreground">
          <Split size={12} aria-hidden="true" />
          Opens {join(leads.map((x) => short(x.id)))}
        </p>
      ) : undefined}
    </>
  )
}

export function SourceLine({ m }: { m: Milestone }) {
  if (!m.source) return
  return (
    <p className="flex items-center gap-1 text-meta text-muted-foreground">
      <Link2 size={12} aria-hidden="true" />
      {m.source}
    </p>
  )
}

export function MilestoneDetail({
  id,
  s,
  dense = false,
  relations = true,
}: {
  id: string
  s: PathState
  dense?: boolean
  relations?: boolean
}) {
  const m = byId(id)
  const d = s.derive(id)
  const isNext = id === s.suggested
  return (
    <div className="flex flex-col gap-2">
      <TagLine d={d} />
      <LapseLines m={m} />
      <DisagreeLine d={d} s={s} />
      {relations ? <Relations m={m} /> : undefined}
      <SourceLine m={m} />
      {isNext && !d.shown ? <StepList m={m} s={s} dense={dense} /> : undefined}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {isNext && !d.shown ? <ContinueButton s={s} size={dense ? 'xs' : 'sm'} /> : undefined}
        <MilestoneActions m={m} d={d} s={s} />
      </div>
    </div>
  )
}

export function PanelStub() {
  return (
    <div className="mt-6 flex flex-col gap-2 border-t border-border pt-4">
      <p className="text-overline text-muted-foreground">Independence · Teaching policy</p>
      <p className="text-meta text-muted-foreground">(unchanged, omitted in the prototype)</p>
    </div>
  )
}

export function Toast({ text }: { text: string | undefined }) {
  if (!text) return
  return (
    <div className="fixed right-6 bottom-6 z-50 rounded-lg border border-border bg-popover px-3 py-2 text-ui shadow-lg">
      Prototype: {text}
    </div>
  )
}
