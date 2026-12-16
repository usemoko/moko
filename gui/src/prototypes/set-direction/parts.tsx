import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Checkbox } from '@moko/ui/components/checkbox'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemMedia,
  ItemTitle,
} from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'
import {
  BookOpen,
  Check,
  CornerDownRight,
  Eye,
  FlaskConical,
  Folder,
  GitMerge,
  Hammer,
  Link2,
  MessageSquare,
  PenLine,
  Search,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

import { MILESTONES, PROFILE_OFFERS, PROJECT } from './script'
import type { Milestone, Step, Turn } from './script'

const titleOf = (id: string): string => MILESTONES.find((m) => m.id === id)?.outcome ?? id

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
        {['Dict grouping', 'Why is my loop slow'].map((name) => (
          <div key={name} className="flex items-center gap-2 px-2 py-1.5 text-muted-foreground">
            <MessageSquare size={14} aria-hidden="true" />
            {name}
          </div>
        ))}
      </div>
    </div>
  )
}

export function ProjectIntro({ goal }: { goal: string }) {
  return (
    <section aria-label="Project" className="flex flex-col items-start gap-3">
      <p className="text-display text-balance">{PROJECT.title}</p>
      <p className="text-body text-muted-foreground">{goal}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="button" size="sm" variant="secondary">
          Continue
        </Button>
      </div>
    </section>
  )
}

export function FlatPath({ children }: { children?: ReactNode }) {
  return (
    <section aria-label="Suggested path" className="flex flex-col gap-2">
      <SectionHeader title="Suggested path" />
      <ol className="list-decimal ps-5 text-body text-muted-foreground">
        {PROJECT.flatPath.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {children}
    </section>
  )
}

const STEP_ICON: Record<Step['kind'], ReactNode> = {
  Practice: <FlaskConical size={14} aria-hidden="true" />,
  Read: <BookOpen size={14} aria-hidden="true" />,
  Build: <Hammer size={14} aria-hidden="true" />,
  Design: <PenLine size={14} aria-hidden="true" />,
}

function MilestoneRow({ m, index, next }: { m: Milestone; index: number; next: boolean }) {
  const merge = m.requires.length > 1
  return (
    <li className="flex gap-3">
      <div className="flex flex-col items-center">
        <span
          className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-meta ${next ? 'border-primary text-primary' : 'border-border text-muted-foreground'}`}
        >
          {index + 1}
        </span>
        <span className="w-px flex-1 bg-border" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body">{m.outcome}</p>
          {next ? <Badge variant="outline">Suggested next</Badge> : undefined}
        </div>
        {m.requires.length > 0 ? (
          <p className="flex items-center gap-1 text-meta text-muted-foreground">
            {merge ? (
              <GitMerge size={12} aria-hidden="true" />
            ) : (
              <CornerDownRight size={12} aria-hidden="true" />
            )}
            Builds on {m.requires.map(titleOf).join(' and ')}
          </p>
        ) : undefined}
        {m.source ? (
          <p className="flex items-center gap-1 text-meta text-muted-foreground">
            <Link2 size={12} aria-hidden="true" />
            {m.source}
          </p>
        ) : undefined}
        {m.steps ? (
          <ul className="mt-1 flex flex-col gap-1">
            {m.steps.map((s) => (
              <li key={s.text} className="flex items-center gap-2 text-ui text-muted-foreground">
                {STEP_ICON[s.kind]}
                <span className="text-foreground">{s.kind}</span>
                <span>{s.text}</span>
              </li>
            ))}
          </ul>
        ) : undefined}
      </div>
    </li>
  )
}

export function MilestoneList() {
  return (
    <ol className="flex flex-col">
      {MILESTONES.map((m, i) => (
        <MilestoneRow key={m.id} m={m} index={i} next={i === 0} />
      ))}
    </ol>
  )
}

export function DirectionSection({ goal }: { goal: string }) {
  return (
    <section aria-label="Direction" className="flex flex-col gap-2">
      <SectionHeader
        title="Direction"
        action={
          <Button type="button" variant="ghost" size="xs">
            Edit
          </Button>
        }
      />
      <p className="text-meta text-muted-foreground">Toward: {goal}</p>
      <MilestoneList />
    </section>
  )
}

export interface ProposalState {
  goal: 'pending' | 'used' | 'kept'
  saved: string[]
  accepted: boolean
}

export function useProposal() {
  const [state, setState] = useState<ProposalState>({ goal: 'pending', saved: [], accepted: false })
  return { state, setState }
}

export function ProposalBody({
  thin,
  proposal,
  onAccept,
}: {
  thin: boolean
  proposal: ReturnType<typeof useProposal>
  onAccept: () => void
}) {
  const { state, setState } = proposal
  const toggle = (offer: string, on: boolean): void =>
    setState((s) => ({
      ...s,
      saved: on ? [...s.saved, offer] : s.saved.filter((x) => x !== offer),
    }))
  return (
    <div className="flex flex-col gap-4">
      {thin ? (
        <p className="text-meta text-muted-foreground">
          Based on your answers and one problem, so treat it as a first guess. I'll suggest changes
          as you go.
        </p>
      ) : undefined}
      <div className="flex flex-col gap-1">
        <p className="text-overline text-muted-foreground">Goal</p>
        <p className="text-meta text-muted-foreground line-through">{PROJECT.goal}</p>
        <p className="text-body">{PROJECT.refinedGoal}</p>
        {state.goal === 'pending' ? (
          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => setState((s) => ({ ...s, goal: 'used' }))}
            >
              Use this goal
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setState((s) => ({ ...s, goal: 'kept' }))}
            >
              Keep mine
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-1 text-meta text-muted-foreground">
            <Check size={12} aria-hidden="true" />
            {state.goal === 'used' ? 'Goal updated' : 'Kept your goal'}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-overline text-muted-foreground">Milestones</p>
        <MilestoneList />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-overline text-muted-foreground">Remember about you, in every Project?</p>
        {PROFILE_OFFERS.map((offer) => (
          <label key={offer} className="flex cursor-pointer items-center gap-2 text-ui">
            <Checkbox
              checked={state.saved.includes(offer)}
              onCheckedChange={(on) => toggle(offer, on === true)}
            />
            {offer}
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={state.accepted}
          onClick={onAccept}
        >
          {state.accepted ? 'Using this direction' : 'Use this direction'}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={state.accepted}>
          Suggest a change
        </Button>
      </div>
    </div>
  )
}

function TurnView({ turn, renderProposal }: { turn: Turn; renderProposal: () => ReactNode }) {
  switch (turn.kind) {
    case 'tutor':
      return <p className="text-body">{turn.text}</p>
    case 'learner':
      return (
        <p className="ms-auto max-w-[80%] rounded-lg bg-secondary px-3 py-2 text-body">
          {turn.text}
        </p>
      )
    case 'practice':
      return (
        <Item variant="outline" size="sm">
          <ItemMedia>
            <FlaskConical size={16} aria-hidden="true" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle className="text-ui">Practice problem {turn.n}</ItemTitle>
            <ItemDescription className="text-ui">{turn.prompt}</ItemDescription>
          </ItemContent>
          <ItemFooter>
            <Badge variant="outline">{turn.outcome === 'solved' ? 'Solved' : 'Partial'}</Badge>
            <span className="text-meta text-muted-foreground">{turn.result}</span>
          </ItemFooter>
        </Item>
      )
    case 'check':
      return (
        <Item variant="outline" size="sm">
          <ItemMedia>
            <Eye size={16} aria-hidden="true" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle className="text-ui">Predict the output</ItemTitle>
            <pre className="mt-1 rounded-md bg-muted px-3 py-2 font-mono text-meta">
              {turn.code}
            </pre>
          </ItemContent>
          <ItemFooter>
            <span className="text-meta text-muted-foreground">
              You said <code>{turn.predicted}</code>, it printed <code>{turn.actual}</code>. A
              generator runs out after one pass.
            </span>
          </ItemFooter>
        </Item>
      )
    case 'search':
      return (
        <p className="flex items-center gap-2 text-meta text-muted-foreground">
          <Search size={12} aria-hidden="true" />
          {turn.text}: {turn.sources.join(', ')}
        </p>
      )
    case 'proposal':
      return <>{renderProposal()}</>
  }
}

export function Transcript({
  turns,
  renderProposal,
}: {
  turns: Turn[]
  renderProposal: () => ReactNode
}) {
  const lastRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (turns.length > 1) lastRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [turns.length])
  return (
    <div className="flex flex-col gap-5">
      {turns.map((t, i) => (
        <div key={i} ref={i === turns.length - 1 ? lastRef : undefined} className="scroll-mt-28">
          <TurnView turn={t} renderProposal={renderProposal} />
        </div>
      ))}
    </div>
  )
}

export function PrototypeNext({ onNext, done }: { onNext: () => void; done: boolean }) {
  if (done) return
  return (
    <button
      type="button"
      onClick={onNext}
      className="cursor-pointer self-center rounded-md border border-dashed border-border px-3 py-1.5 text-meta text-muted-foreground hover:text-foreground"
    >
      Prototype: play next turn (N)
    </button>
  )
}

export function FakeComposer({ chip }: { chip?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {chip}
      <div className="rounded-xl border border-border bg-background px-4 py-3 text-body text-muted-foreground">
        Reply to the tutor…
      </div>
    </div>
  )
}

export function JustPlanChip({ onClick }: { onClick: () => void }) {
  return (
    <Badge
      variant="outline"
      render={<button type="button" onClick={onClick} />}
      className="cursor-pointer self-start"
    >
      Just plan it
    </Badge>
  )
}

export function DismissedNote() {
  return (
    <p className="text-meta text-muted-foreground">
      Hidden for this Project. You can still set a direction from the project menu.
    </p>
  )
}

export { ItemActions }
