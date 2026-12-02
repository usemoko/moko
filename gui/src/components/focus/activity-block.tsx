import type { FocusActivity } from '@moko/agent-contract/focus'

import { activityKindLabel, formatWhen } from '../focus-recap-lib'

export function ActivityBlock({
  activity,
  overline,
}: {
  activity: FocusActivity
  overline: string
}) {
  return (
    <section aria-label="Activity" className="flex flex-col gap-3">
      <p className="text-overline text-muted-foreground">{overline}</p>
      <h3 className="text-ui">{activityKindLabel(activity.kind)}</h3>
      <p className="text-meta">{formatWhen(activity.createdAt)}</p>
      <p className="text-body whitespace-pre-wrap">{activity.text}</p>
    </section>
  )
}
