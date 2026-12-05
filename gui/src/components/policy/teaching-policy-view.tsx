import type { TeachingDialId, TeachingDialLevel } from '@moko/agent-contract'
import type {
  PolicyChange,
  PolicyDial,
  PolicyGeneration,
  PolicyValueSource,
  TagMergeConflict,
  TeachingPolicyView as PolicyView,
} from '@moko/agent-contract/teaching-policy'
import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { Item, ItemContent, ItemDescription } from '@moko/ui/components/item'
import { NativeSelect, NativeSelectOption } from '@moko/ui/components/native-select'
import { useState } from 'react'

import { DIAL_LABELS, levelLabel } from '../../lib/teaching-text'

interface TeachingPolicyViewProps {
  view: PolicyView
  conflicts: TagMergeConflict[]
  busy: boolean
  error: string | undefined
  onSetOverride: (dial: TeachingDialId, level: TeachingDialLevel) => void
  onRemoveOverride: (dial: TeachingDialId) => void
  onRenameTag: (from: string, to: string) => void
  onMergeTags: (from: string, into: string) => void
}

function attempts(count: number): string {
  return count === 1 ? '1 attempt' : `${count} attempts`
}

function sourceLabel(source: PolicyValueSource, citedIds: readonly string[]): string {
  switch (source) {
    case 'default':
      return 'Default'
    case 'generated':
      return 'Set when this started'
    case 'adapted':
      return `Adapted because of ${attempts(citedIds.length)}`
    case 'learner':
      return 'Set by you'
    case 'profile':
      return 'From your profile'
  }
}

function changeReason(change: PolicyChange): string {
  if (change.trigger === 'tag_merge') return 'After a tag change'
  if (change.trigger === 'correction') return 'Restored after a correction'
  if (change.source === 'learner' && change.to === null) return 'Your override removed'
  return sourceLabel(change.source, change.citedIds)
}

function changeText(change: PolicyChange): string {
  const tag = change.tag === null ? '' : ` (${change.tag})`
  const level = change.to === null ? 'Cleared' : levelLabel(change.to)
  return `${DIAL_LABELS[change.dial]}${tag}: ${level} · ${changeReason(change)}`
}

function optionLabel(dial: PolicyDial, level: TeachingDialLevel): string {
  return dial.learnerOnlyLevels.includes(level)
    ? `${levelLabel(level)} (only you can choose this)`
    : levelLabel(level)
}

function DialRow({
  dial,
  busy,
  onSetOverride,
  onRemoveOverride,
}: {
  dial: PolicyDial
  busy: boolean
  onSetOverride: TeachingPolicyViewProps['onSetOverride']
  onRemoveOverride: TeachingPolicyViewProps['onRemoveOverride']
}) {
  const label = DIAL_LABELS[dial.dial]
  const handleChange = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const level = dial.levels.find((candidate) => candidate === event.target.value)
    if (level === undefined) onRemoveOverride(dial.dial)
    else onSetOverride(dial.dial, level)
  }
  return (
    <section role="group" aria-label={label} className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-ui">{label}</h3>
        <span className="text-ui">{levelLabel(dial.level)}</span>
      </div>
      <p className="text-meta text-muted-foreground">{sourceLabel(dial.source, dial.citedIds)}</p>
      <NativeSelect
        size="sm"
        className="w-full"
        aria-label={`${label} level`}
        value={dial.override ?? ''}
        disabled={busy}
        onChange={handleChange}
      >
        <NativeSelectOption value="">Moko decides</NativeSelectOption>
        {dial.levels.map((level) => (
          <NativeSelectOption key={level} value={level}>
            {optionLabel(dial, level)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {dial.tags.length > 0 ? (
        <ul className="flex flex-col gap-1 pl-2">
          {dial.tags.map((tag) => (
            <li key={tag.tag} className="flex flex-col">
              <span className="text-meta">
                {tag.tag}: {levelLabel(tag.level)}
              </span>
              <span className="text-meta text-muted-foreground">
                {sourceLabel(tag.source, tag.citedIds)}
              </span>
            </li>
          ))}
        </ul>
      ) : undefined}
    </section>
  )
}

function TagSelect({
  label,
  tags,
  value,
  onChange,
}: {
  label: string
  tags: readonly string[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <NativeSelect
      size="sm"
      className="w-full"
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <NativeSelectOption value="">Choose a tag</NativeSelectOption>
      {tags.map((tag) => (
        <NativeSelectOption key={tag} value={tag}>
          {tag}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
}

function TagTools({
  tags,
  busy,
  onRenameTag,
  onMergeTags,
}: {
  tags: readonly string[]
  busy: boolean
  onRenameTag: TeachingPolicyViewProps['onRenameTag']
  onMergeTags: TeachingPolicyViewProps['onMergeTags']
}) {
  const [renameFrom, setRenameFrom] = useState('')
  const [renameTo, setRenameTo] = useState('')
  const [mergeFrom, setMergeFrom] = useState('')
  const [mergeInto, setMergeInto] = useState('')
  const canRename = renameFrom !== '' && renameTo.trim() !== '' && !busy
  const canMerge = mergeFrom !== '' && mergeInto !== '' && mergeFrom !== mergeInto && !busy
  const handleRename = (): void => {
    onRenameTag(renameFrom, renameTo.trim())
    setRenameTo('')
  }
  const handleMerge = (): void => onMergeTags(mergeFrom, mergeInto)
  return (
    <section aria-label="Concept tags" className="flex flex-col gap-3">
      <h3 className="text-ui">Concept tags</h3>
      <div className="flex flex-col gap-1.5">
        <TagSelect label="Rename tag" tags={tags} value={renameFrom} onChange={setRenameFrom} />
        <Input
          aria-label="New tag name"
          value={renameTo}
          onChange={(event) => setRenameTo(event.target.value)}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!canRename}
          onClick={handleRename}
        >
          Rename
        </Button>
      </div>
      <div className="flex flex-col gap-1.5">
        <TagSelect label="Merge tag" tags={tags} value={mergeFrom} onChange={setMergeFrom} />
        <TagSelect label="Into tag" tags={tags} value={mergeInto} onChange={setMergeInto} />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!canMerge}
          onClick={handleMerge}
        >
          Merge
        </Button>
      </div>
    </section>
  )
}

function generationLead(generation: PolicyGeneration, scope: 'project' | 'chat'): string {
  const where = scope === 'project' ? 'Project' : 'chat'
  return generation.trigger === 'goal'
    ? 'Updated after the goal changed because'
    : `Set when this ${where} started because`
}

function GenerationReasons({
  generation,
  scope,
}: {
  generation: PolicyGeneration
  scope: 'project' | 'chat'
}) {
  return (
    <Item variant="outline" render={<section aria-label="Why teaching starts here" />}>
      <ItemContent className="gap-1.5">
        <h3 className="text-ui">Why teaching starts here</h3>
        <ItemDescription className="line-clamp-none text-meta">
          {generationLead(generation, scope)}: {generation.analysis}
        </ItemDescription>
        <ul className="flex flex-col gap-1">
          {generation.reasons.map((reason) => (
            <li key={`${reason.dial}-${reason.tag ?? ''}`} className="text-meta">
              {DIAL_LABELS[reason.dial]}
              {reason.tag === null ? '' : ` (${reason.tag})`}: {levelLabel(reason.level)} ·{' '}
              {reason.reason}
            </li>
          ))}
        </ul>
      </ItemContent>
    </Item>
  )
}

function TeachingPolicyView({
  view,
  conflicts,
  busy,
  error,
  onSetOverride,
  onRemoveOverride,
  onRenameTag,
  onMergeTags,
}: TeachingPolicyViewProps) {
  return (
    <div className="flex flex-col gap-5">
      <p className="text-meta text-muted-foreground">
        How Moko teaches in this {view.scope.kind === 'project' ? 'Project' : 'chat'}. Your choices
        stay until you remove them.
      </p>
      {error === undefined ? undefined : (
        <p role="alert" className="text-meta text-destructive">
          {error}
        </p>
      )}
      {conflicts.length > 0 ? (
        <Alert role="status" variant="warning">
          <AlertDescription className="text-meta">
            <p>The merge kept your setting on the target tag and dropped these:</p>
            <ul>
              {conflicts.map((conflict) => (
                <li key={conflict.dial}>
                  {DIAL_LABELS[conflict.dial]}: kept {levelLabel(conflict.kept)}, dropped{' '}
                  {levelLabel(conflict.dropped)}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : undefined}
      {view.generation === undefined ? undefined : (
        <GenerationReasons generation={view.generation} scope={view.scope.kind} />
      )}
      {view.dials.map((dial) => (
        <DialRow
          key={dial.dial}
          dial={dial}
          busy={busy}
          onSetOverride={onSetOverride}
          onRemoveOverride={onRemoveOverride}
        />
      ))}
      {view.tags.length > 0 ? (
        <TagTools
          tags={view.tags}
          busy={busy}
          onRenameTag={onRenameTag}
          onMergeTags={onMergeTags}
        />
      ) : undefined}
      <section aria-label="Changes" className="flex flex-col gap-1.5">
        <h3 className="text-ui">Changes</h3>
        {view.changes.length === 0 ? (
          <p className="text-meta text-muted-foreground">No changes yet.</p>
        ) : (
          <ul aria-label="Change log" className="flex flex-col gap-1">
            {view.changes.map((change, index) => (
              <li key={`${change.snapshotId}-${index}`} className="text-meta">
                {changeText(change)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export { TeachingPolicyView }
