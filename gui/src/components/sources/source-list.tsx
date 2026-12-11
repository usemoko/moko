import type { ProjectSourceMetadata } from '@moko/agent-contract/project-sources'
import { Skeleton } from '@moko/ui/components/skeleton'

import { SourceRow } from './source-row'
import type { useRename } from './use-row-actions'

interface SourceListProps {
  sources: ProjectSourceMetadata[]
  loaded: boolean
  busy: boolean
  rename: ReturnType<typeof useRename>
  onOpen: (id: string) => void
  onReplace: (source: ProjectSourceMetadata) => void
  onDelete: (source: ProjectSourceMetadata) => void
}

function LoadingRows() {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" data-testid="sources-loading">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  )
}

export function SourceList(props: SourceListProps) {
  const { sources, loaded, busy, rename } = props
  if (!loaded) return <LoadingRows />
  if (sources.length === 0) return undefined
  return (
    <ul
      className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border bg-card"
      aria-label="Source list"
    >
      {sources.map((source) => (
        <SourceRow
          key={source.id}
          source={source}
          busy={busy}
          rename={
            rename.renamingId === source.id
              ? {
                  value: rename.value,
                  onChange: rename.setValue,
                  onSave: () => void rename.handleSave(),
                  onCancel: rename.handleCancel,
                }
              : undefined
          }
          onOpen={() => props.onOpen(source.id)}
          onRename={() => rename.handleStart(source)}
          onReplace={() => props.onReplace(source)}
          onDelete={() => props.onDelete(source)}
        />
      ))}
    </ul>
  )
}
