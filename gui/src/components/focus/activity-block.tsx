import type { FocusActivity } from '@moko/agent-contract/focus'
import { History } from 'lucide-react'

import { activityKindLabel } from '../focus-recap-lib'
import { activityLabel } from '../home/activity-label'

function plain(text: string): string {
  return text
    .replaceAll(/[*_`#>]+/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
}

export function ActivityBlock({
  activity,
  overline,
}: {
  activity: FocusActivity
  overline: string
}) {
  return (
    <section aria-label="Activity" className="flex flex-col gap-3">
      <h2 className="text-heading">{overline}</h2>
      <div className="flex items-start gap-3 rounded-lg border bg-card px-4 py-3">
        <History
          size={16}
          strokeWidth={1.5}
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-muted-foreground"
        />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-meta text-muted-foreground">
            {activityKindLabel(activity.kind)} · {activityLabel(activity.createdAt)}
          </p>
          <p className="line-clamp-2 text-ui font-normal">{plain(activity.text)}</p>
        </div>
      </div>
    </section>
  )
}
