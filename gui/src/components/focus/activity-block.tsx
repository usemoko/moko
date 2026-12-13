import type { FocusActivity } from '@moko/agent-contract/focus'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import {
  ArrowRight,
  CircleCheck,
  CircleDashed,
  Eye,
  History,
  Inbox,
  MessagesSquare,
  SkipForward,
  Sparkles,
  User,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { activityKindLabel } from '../focus-recap-lib'
import { activityLabel } from '../home/activity-label'

function plain(text: string): string {
  return text
    .replaceAll(/[*_`#>]+/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
}

function ExchangeLine({
  speaker,
  icon: Icon,
  text,
}: {
  speaker: string
  icon: LucideIcon
  text: string
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon
        size={16}
        strokeWidth={1.5}
        aria-label={speaker}
        className="mt-0.5 shrink-0 text-muted-foreground"
      />
      <p className="line-clamp-2 min-w-0 text-ui font-normal">{plain(text)}</p>
    </div>
  )
}

function ActivityBody({ activity }: { activity: FocusActivity }) {
  const { exchange } = activity
  if (!exchange) {
    return <p className="line-clamp-2 pl-7 text-ui font-normal">{plain(activity.text)}</p>
  }
  return (
    <>
      {exchange.user ? <ExchangeLine speaker="You" icon={User} text={exchange.user} /> : undefined}
      {exchange.reply ? (
        <ExchangeLine speaker="Moko" icon={Sparkles} text={exchange.reply} />
      ) : undefined}
    </>
  )
}

const KIND_ICON: Record<FocusActivity['kind'], LucideIcon> = {
  empty: Inbox,
  explanation: MessagesSquare,
  'unfinished-problem': CircleDashed,
  skip: SkipForward,
  reveal: Eye,
  attempt: CircleCheck,
}

function ActivityHeader({ activity, chatTitle }: { activity: FocusActivity; chatTitle?: string }) {
  const KindIcon = KIND_ICON[activity.kind]
  return (
    <div className="flex items-center gap-3">
      <History
        size={16}
        strokeWidth={1.5}
        aria-hidden="true"
        className="shrink-0 text-muted-foreground"
      />
      <p className="min-w-0 truncate text-meta text-muted-foreground">
        {chatTitle ? (
          <>
            <span className="font-semibold">{chatTitle}</span>
            {' · '}
          </>
        ) : undefined}
        {activityLabel(activity.createdAt)}
      </p>
      <Badge variant="outline" className="ml-auto shrink-0 font-normal text-muted-foreground">
        <KindIcon strokeWidth={1.5} aria-hidden="true" data-icon="inline-start" />
        {activityKindLabel(activity.kind)}
      </Badge>
    </div>
  )
}

export function ActivityBlock({
  activity,
  overline,
  chatTitle,
  onContinue,
  disabled,
}: {
  activity: FocusActivity
  overline: string
  chatTitle?: string
  onContinue?: () => void
  disabled?: boolean
}) {
  return (
    <section aria-label="Activity" className="flex flex-col gap-3">
      <h2 className="text-heading">{overline}</h2>
      <div className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="flex flex-col gap-2">
          <ActivityHeader activity={activity} chatTitle={chatTitle} />
          <ActivityBody activity={activity} />
        </div>
        {onContinue ? (
          <div className="flex">
            <Button size="sm" variant="secondary" onClick={onContinue} disabled={disabled}>
              Continue Learning
              <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </div>
        ) : undefined}
      </div>
    </section>
  )
}
