import type { ProjectSourceMetadata } from '@moko/agent-contract/project-sources'
import { Button } from '@moko/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import { Input } from '@moko/ui/components/input'
import { Ellipsis } from 'lucide-react'
import type { KeyboardEvent } from 'react'

import { KIND_ICONS, KIND_LABELS, formatFetched, hostOf } from './kinds'

interface RowRename {
  value: string
  onChange: (value: string) => void
  onSave: () => void
  onCancel: () => void
}

export interface SourceRowProps {
  source: ProjectSourceMetadata
  busy: boolean
  rename?: RowRename
  onOpen: () => void
  onRename: () => void
  onReplace: () => void
  onDelete: () => void
}

export function sourceMeta(source: ProjectSourceMetadata): string[] {
  const parts: string[] = [KIND_LABELS[source.kind]]
  const host = source.originUrl === undefined ? undefined : hostOf(source.originUrl)
  if (host !== undefined) parts.push(host)
  if (source.fetchedAt !== undefined) parts.push(`Fetched ${formatFetched(source.fetchedAt)}`)
  return parts
}

function RenameInput({ rename, name }: { rename: RowRename; name: string }) {
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault()
      rename.onSave()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      rename.onCancel()
    }
  }
  return (
    <Input
      autoFocus
      aria-label={`Rename ${name}`}
      value={rename.value}
      onChange={(event) => rename.onChange(event.target.value)}
      onKeyDown={handleKeyDown}
      className="text-ui"
    />
  )
}

function RowSummary({ source }: { source: ProjectSourceMetadata }) {
  const Icon = KIND_ICONS[source.kind]
  const unreadable = source.unreadablePages?.length ?? 0
  return (
    <>
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
      <span className="flex min-w-0 flex-col items-start">
        <span className="w-full truncate text-ui">{source.name}</span>
        <span className="text-meta text-muted-foreground">
          {sourceMeta(source).join(' · ')}
          {unreadable > 0 ? (
            <span className="text-warning"> · {unreadable} pages unreadable</span>
          ) : undefined}
        </span>
      </span>
    </>
  )
}

export function SourceRow(props: SourceRowProps) {
  const { source, busy, rename } = props
  return (
    <li className="flex min-w-0 items-center gap-2">
      {rename ? (
        <div className="flex-1">
          <RenameInput rename={rename} name={source.name} />
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={props.onOpen}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-muted"
        >
          <RowSummary source={source} />
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              aria-label={`Actions for ${source.name}`}
            />
          }
        >
          <Ellipsis size={16} strokeWidth={1.5} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={props.onRename}>Rename</DropdownMenuItem>
          <DropdownMenuItem onClick={props.onReplace}>Replace</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={props.onDelete}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}
