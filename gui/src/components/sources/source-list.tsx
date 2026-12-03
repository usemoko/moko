import type { ProjectSourceMetadata } from '@moko/agent-contract/project-sources'
import { Button } from '@moko/ui/components/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@moko/ui/components/empty'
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
  onAdd: () => void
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

function EmptySources({ onAdd }: { onAdd: () => void }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>No sources yet</EmptyTitle>
        <EmptyDescription>
          Add material you want Moko to teach from: lecture notes, papers, web pages.
        </EmptyDescription>
      </EmptyHeader>
      <Button type="button" onClick={onAdd}>
        Add source
      </Button>
    </Empty>
  )
}

export function SourceList(props: SourceListProps) {
  const { sources, loaded, busy, rename } = props
  if (!loaded) return <LoadingRows />
  if (sources.length === 0) return <EmptySources onAdd={props.onAdd} />
  return (
    <ul className="flex flex-col gap-1" aria-label="Source list">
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
