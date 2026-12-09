import type { FocusActivity } from '@moko/agent-contract/focus'
import { Card } from '@moko/ui/components/card'
import { IconTile } from '@moko/ui/components/icon-tile'
import { SectionHeader } from '@moko/ui/components/section-header'
import { History } from 'lucide-react'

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
      <SectionHeader as="p" title={overline} />
      <Card className="gap-3 px-4">
        <div className="flex items-center gap-3">
          <IconTile>
            <History strokeWidth={1.5} />
          </IconTile>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h3 className="text-heading">{activityKindLabel(activity.kind)}</h3>
            <p className="text-meta">{formatWhen(activity.createdAt)}</p>
          </div>
        </div>
        <p className="text-body whitespace-pre-wrap">{activity.text}</p>
      </Card>
    </section>
  )
}
