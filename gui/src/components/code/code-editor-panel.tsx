import type { CodeLanguage, CodeVersion } from '@moko/agent-contract'
import { CodeLanguage as CodeLanguageType } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@moko/ui/components/select'
import { Spinner } from '@moko/ui/components/spinner'
import { RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'

import { getCodeVersion } from '../../lib/code-versions'
import { ContextPanel } from '../context-panel'
import { InlineError } from '../inline-error'
import { CodeEditor } from './code-editor'
import { LANGUAGE_LABELS, withLanguage } from './use-code-draft'
import type { CodeDraft } from './use-code-draft'

const LANGUAGES = Object.keys(LANGUAGE_LABELS) as CodeLanguage[]
const PANEL_WIDTH = '30rem'

type VersionLoad =
  | { status: 'loading'; id: string }
  | { status: 'ready'; id: string; version: CodeVersion }
  | { status: 'error'; id: string; message: string }

export interface CodeEditorPanelProps {
  chatId: string
  open: boolean
  onClose: () => void
  draft: CodeDraft
  onDraftChange: (draft: CodeDraft) => void
  onClear: () => void
  latestVersion: number
  onSend: () => void
  sendBlockedReason?: string
  viewingVersionId?: string
  onBackToDraft: () => void
}

function useVersion(chatId: string, id: string | undefined) {
  const [load, setLoad] = useState<VersionLoad | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (id === undefined) {
      setLoad(undefined)
      return
    }
    let live = true
    setLoad({ status: 'loading', id })
    getCodeVersion(chatId, id).then(
      (version) => live && setLoad({ status: 'ready', id, version }),
      (error: unknown) =>
        live &&
        setLoad({
          status: 'error',
          id,
          message: error instanceof Error ? error.message : 'Could not open that version.',
        }),
    )
    return () => {
      live = false
    }
  }, [attempt, chatId, id])
  return { load: load?.id === id ? load : undefined, retry: () => setAttempt((n) => n + 1) }
}

function LanguageSelect({
  value,
  onChange,
}: {
  value: CodeLanguage
  onChange: (language: CodeLanguage) => void
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (CodeLanguageType.allows(next)) onChange(next)
      }}
    >
      <SelectTrigger size="sm" aria-label="Language">
        <SelectValue>{(language: CodeLanguage) => LANGUAGE_LABELS[language]}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {LANGUAGES.map((language) => (
          <SelectItem key={language} value={language}>
            {LANGUAGE_LABELS[language]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function Heading({ name, label }: { name: string; label: string }) {
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="truncate" title={name}>
        {name}
      </span>
      <span className="shrink-0 text-meta font-normal">{label}</span>
    </span>
  )
}

function DraftBody({
  draft,
  onDraftChange,
  onSend,
  sendBlockedReason,
}: Pick<CodeEditorPanelProps, 'draft' | 'onDraftChange' | 'onSend' | 'sendBlockedReason'>) {
  const empty = draft.text.trim() === ''
  const reason = sendBlockedReason ?? (empty ? 'Write some code to send it.' : undefined)
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">
        <CodeEditor
          value={draft.text}
          language={draft.language}
          label="Code"
          onChange={(text) => onDraftChange({ ...draft, text })}
        />
      </div>
      <div className="flex shrink-0 items-center justify-end gap-3">
        {reason === undefined ? undefined : (
          <output className="min-w-0 flex-1 truncate text-meta">{reason}</output>
        )}
        <Button type="button" disabled={reason !== undefined} onClick={onSend}>
          Send to chat
        </Button>
      </div>
    </div>
  )
}

function VersionBody({
  load,
  onRetry,
  onEditCopy,
}: {
  load: VersionLoad | undefined
  onRetry: () => void
  onEditCopy: (version: CodeVersion) => void
}) {
  if (load === undefined || load.status === 'loading') {
    return (
      <div className="flex items-center gap-2 text-ui text-muted-foreground" aria-busy="true">
        <Spinner />
        Opening this version…
      </div>
    )
  }
  if (load.status === 'error') {
    return <InlineError message={load.message} onRetry={onRetry} />
  }
  const { version } = load
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">
        <CodeEditor value={version.text} language={version.language} label="Code" readOnly />
      </div>
      <div className="flex shrink-0 items-center justify-end gap-3">
        <p className="min-w-0 flex-1 text-meta">
          What you sent as v{version.version}. Editing a copy replaces your draft.
        </p>
        <Button type="button" onClick={() => onEditCopy(version)}>
          Edit a copy
        </Button>
      </div>
    </div>
  )
}

export function CodeEditorPanel(props: CodeEditorPanelProps) {
  const { chatId, open, onClose, draft, onDraftChange, latestVersion, viewingVersionId } = props
  const { load, retry } = useVersion(chatId, viewingVersionId)
  const viewing = viewingVersionId !== undefined
  const shown = load?.status === 'ready' ? load.version : undefined
  const handleEditCopy = (version: CodeVersion): void => {
    onDraftChange({ name: version.name, language: version.language, text: version.text })
    props.onBackToDraft()
  }
  const heading = viewing ? (
    <Heading
      name={shown?.name ?? 'Sent code'}
      label={shown ? `v${shown.version} · Read-only` : ''}
    />
  ) : (
    <Heading name={draft.name} label={`v${latestVersion + 1} draft`} />
  )
  const actions = viewing ? (
    <Button type="button" variant="ghost" size="sm" onClick={props.onBackToDraft}>
      Back to draft
    </Button>
  ) : (
    <>
      <LanguageSelect
        value={draft.language}
        onChange={(language) => onDraftChange(withLanguage(draft, language))}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Clear code"
        disabled={draft.text === ''}
        onClick={props.onClear}
      >
        <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
      </Button>
    </>
  )
  return (
    <ContextPanel
      open={open}
      title="Code editor"
      heading={heading}
      actions={actions}
      width={PANEL_WIDTH}
      onClose={onClose}
    >
      {viewing ? (
        <VersionBody load={load} onRetry={retry} onEditCopy={handleEditCopy} />
      ) : (
        <DraftBody
          draft={draft}
          onDraftChange={onDraftChange}
          onSend={props.onSend}
          {...(props.sendBlockedReason === undefined
            ? {}
            : { sendBlockedReason: props.sendBlockedReason })}
        />
      )}
    </ContextPanel>
  )
}
