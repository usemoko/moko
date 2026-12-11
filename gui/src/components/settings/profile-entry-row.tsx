import { PROFILE_STATED_CATEGORIES } from '@moko/agent-contract/learner-profile'
import type { ProfileEntry, ProfileStatedCategory } from '@moko/agent-contract/learner-profile'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { NativeSelect, NativeSelectOption } from '@moko/ui/components/native-select'
import { useState } from 'react'

import type { ProfileEntryPatch } from '../../lib/learner-profile'
import {
  DIAL_LINK_OPTIONS,
  dialLinkFor,
  dialLinkLabel,
  dialLinkValue,
  STATED_CATEGORY_LABELS,
} from '../../lib/teaching-text'

interface ProfileEntryActions {
  onSave: (entry: ProfileEntry, patch: ProfileEntryPatch & { text: string }) => Promise<void>
  onDelete: (entry: ProfileEntry) => void
  onDismiss: (entry: ProfileEntry) => void
  onReconfirm: (entry: ProfileEntry) => void
  onUnmerge: (entry: ProfileEntry) => void
}

function DialLinkSelect({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <NativeSelect
      aria-label={label}
      size="sm"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <NativeSelectOption value="">Sets no Teaching dial level</NativeSelectOption>
      {DIAL_LINK_OPTIONS.map((option) => (
        <NativeSelectOption key={option.value} value={option.value}>
          {option.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
}

function CategorySelect({
  label,
  value,
  onChange,
}: {
  label: string
  value: ProfileStatedCategory
  onChange: (value: ProfileStatedCategory) => void
}) {
  return (
    <NativeSelect
      aria-label={label}
      size="sm"
      value={value}
      onChange={(event) =>
        onChange(
          PROFILE_STATED_CATEGORIES.find((category) => category === event.target.value) ?? value,
        )
      }
    >
      {PROFILE_STATED_CATEGORIES.map((category) => (
        <NativeSelectOption key={category} value={category}>
          {STATED_CATEGORY_LABELS[category]}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
}

function EntryEditor({
  entry,
  onSave,
  onCancel,
}: {
  entry: ProfileEntry
  onSave: ProfileEntryActions['onSave']
  onCancel: () => void
}) {
  const [text, setText] = useState(entry.text)
  const [dialLink, setDialLink] = useState(dialLinkValue(entry.dialLink))
  const [category, setCategory] = useState<ProfileStatedCategory>(entry.category ?? 'preference')
  const save = () => {
    const linkChanged = dialLink !== dialLinkValue(entry.dialLink)
    void onSave(entry, {
      text: text.trim(),
      ...(entry.kind === 'stated' && category !== entry.category ? { category } : {}),
      ...(entry.kind === 'stated' && linkChanged
        ? { dialLink: dialLinkFor(dialLink) ?? null }
        : {}),
    })
  }
  return (
    <div className="flex flex-col gap-2">
      <Input
        aria-label="Entry text"
        value={text}
        maxLength={90}
        onChange={(event) => setText(event.target.value)}
      />
      {entry.kind === 'stated' && (
        <>
          <CategorySelect label="Kind of entry" value={category} onChange={setCategory} />
          <DialLinkSelect label="Teaching dial level" value={dialLink} onChange={setDialLink} />
        </>
      )}
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={save} disabled={text.trim().length === 0}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

function EntryBadges({ entry }: { entry: ProfileEntry }) {
  return (
    <div className="flex flex-wrap gap-1">
      <Badge variant={entry.kind === 'stated' ? 'secondary' : 'outline'}>
        {entry.kind === 'stated' ? 'Stated' : 'Observed'}
      </Badge>
      {entry.category !== undefined && (
        <Badge variant="outline">{STATED_CATEGORY_LABELS[entry.category]}</Badge>
      )}
      {entry.state === 'tentative' && <Badge variant="outline">Tentative</Badge>}
      {entry.state === 'stale' && <Badge variant="outline">Stale</Badge>}
    </div>
  )
}

function EntrySources({ entry }: { entry: ProfileEntry }) {
  if (entry.evidence.length === 0 && entry.mergedFrom === undefined) return null
  return (
    <div className="flex flex-col gap-1 text-meta text-muted-foreground">
      {entry.mergedFrom !== undefined && (
        <p>Merged from: {entry.mergedFrom.map((source) => `“${source.text}”`).join(' and ')}</p>
      )}
      {entry.evidence.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {entry.evidence.map((item) => (
            <li key={item.kind === 'attempt' ? item.attemptId : `${item.chatId}:${item.excerpt}`}>
              {item.kind === 'attempt' ? 'Attempt' : 'Message'} in “{item.chatTitle || 'Untitled'}”:{' '}
              {item.excerpt}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ProfileEntryRow({
  entry,
  actions,
}: {
  entry: ProfileEntry
  actions: ProfileEntryActions
}) {
  const [editing, setEditing] = useState(false)
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <EntryBadges entry={entry} />
          {!editing && <span className="text-ui break-words">{entry.text}</span>}
          {entry.dialLink !== undefined && !editing && (
            <span className="text-meta text-muted-foreground">
              Sets {dialLinkLabel(entry.dialLink)}
            </span>
          )}
        </div>
        {!editing && (
          <div className="flex shrink-0 flex-wrap justify-end gap-1">
            {entry.state === 'stale' && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => actions.onReconfirm(entry)}
              >
                Reconfirm
              </Button>
            )}
            {entry.mergedFrom !== undefined && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => actions.onUnmerge(entry)}
              >
                Undo merge
              </Button>
            )}
            <Button type="button" size="xs" variant="ghost" onClick={() => setEditing(true)}>
              Edit
            </Button>
            {entry.kind === 'observed' && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => actions.onDismiss(entry)}
              >
                Dismiss
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="destructive"
              onClick={() => actions.onDelete(entry)}
            >
              Delete
            </Button>
          </div>
        )}
      </div>
      {editing && (
        <EntryEditor
          entry={entry}
          onCancel={() => setEditing(false)}
          onSave={async (target, patch) => {
            await actions.onSave(target, patch)
            setEditing(false)
          }}
        />
      )}
      <EntrySources entry={entry} />
    </li>
  )
}

export { CategorySelect, DialLinkSelect }
export type { ProfileEntryActions }
