import type { ProjectSource } from '@moko/agent-contract/project-sources'
import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'

import { KIND_LABELS, formatFetched } from './kinds'

interface SourceDetailProps {
  source: ProjectSource
  busy: boolean
  onRefresh: () => void
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-meta text-muted-foreground">{label}</dt>
      <dd className="text-ui break-all">{value}</dd>
    </div>
  )
}

export function SourceDetail({ source, busy, onRefresh }: SourceDetailProps) {
  const unreadable = source.unreadablePages ?? []
  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col gap-3">
        <DetailRow label="Kind" value={KIND_LABELS[source.kind]} />
        {source.originUrl ? <DetailRow label="Origin" value={source.originUrl} /> : undefined}
        {source.fetchedAt === undefined ? undefined : (
          <DetailRow label="Fetched" value={formatFetched(source.fetchedAt)} />
        )}
        {unreadable.length > 0 ? (
          <DetailRow label="Unreadable pages" value={unreadable.join(', ')} />
        ) : undefined}
      </dl>
      {source.kind === 'url' ? (
        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onRefresh}>
          Refresh from URL
        </Button>
      ) : undefined}
      {source.passagesWithheld === true ? (
        <Alert data-testid="passages-withheld">
          <AlertDescription>
            Some passages are withheld until you submit or reveal the active practice problem.
          </AlertDescription>
        </Alert>
      ) : undefined}
      <pre
        aria-label="Passages"
        className="max-h-80 overflow-y-auto rounded-md bg-muted/40 p-3 text-ui whitespace-pre-wrap"
      >
        {source.passages.map((p) => p.text).join('')}
      </pre>
    </div>
  )
}
