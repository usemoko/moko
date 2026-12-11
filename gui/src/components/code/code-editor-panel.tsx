import type { EditorView } from '@codemirror/view'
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
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { getCodeVersion } from '../../lib/code-versions'
import { fadeSwap } from '../../lib/motion'
import { TeachingCue } from '../chat/teaching-cue'
import { ContextPanel } from '../context-panel'
import { InlineError } from '../inline-error'
import { CodeEditor } from './code-editor'
import { flashNote, noteMarks } from './code-note-marks'
import type { MarkedNote, NoteAnchor } from './code-note-marks'
import { CodeNotesStrip } from './code-notes-strip'
import { LANGUAGE_LABELS, withLanguage } from './use-code-draft'
import type { CodeDraft } from './use-code-draft'
import { markedNotes } from './use-code-notes'
import type { CodeNotes, ShownNote } from './use-code-notes'

const LANGUAGES = Object.keys(LANGUAGE_LABELS) as CodeLanguage[]
const PANEL_WIDTH = '30rem'
const FLASH_MS = 900

type VersionLoad =
  | { status: 'loading'; id: string }
  | { status: 'ready'; id: string; version: CodeVersion }
  | { status: 'error'; id: string; message: string }

type FlashRequest = { id: string; nonce: number }

export interface StarterOffer {
  onReplace: () => void
  onDismiss: () => void
}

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
  viewingNoteNumber?: number
  onBackToDraft: () => void
  onEditCopy: (version: CodeVersion) => void
  notes?: CodeNotes
  onAskAboutNote: (note: ShownNote) => void
  starterOffer?: StarterOffer
}

function useVersion(chatId: string, id: string | undefined) {
  const [load, setLoad] = useState<VersionLoad | undefined>(undefined)
  const [loadRequest, setLoadRequest] = useState(0)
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
  }, [loadRequest, chatId, id])
  return { load: load?.id === id ? load : undefined, retry: () => setLoadRequest((n) => n + 1) }
}

function useNoteEditor(
  marked: readonly MarkedNote[],
  options: {
    positions?: ReadonlyMap<string, { from: number; to: number }>
    onOpen: (id: string) => void
    onAnchors?: (anchors: NoteAnchor[]) => void
    flashRequest?: FlashRequest | undefined
  },
) {
  const view = useRef<EditorView | undefined>(undefined)
  const latest = useRef(options)
  latest.current = options
  const extensions = useMemo(
    () =>
      noteMarks({
        notes: marked,
        ...(latest.current.positions === undefined ? {} : { saved: latest.current.positions }),
        onOpen: (id) => latest.current.onOpen(id),
        onAnchors: (anchors) => latest.current.onAnchors?.(anchors),
      }),
    [marked],
  )
  const { flashRequest } = options
  useEffect(() => {
    const current = view.current
    if (flashRequest === undefined || current === undefined) return
    current.dispatch({ effects: flashNote.of(flashRequest.id) })
    const timer = setTimeout(() => current.dispatch({ effects: flashNote.of(undefined) }), FLASH_MS)
    return () => clearTimeout(timer)
  }, [flashRequest])
  const onView = useMemo(
    () => (next: EditorView | undefined) => {
      view.current = next
    },
    [],
  )
  return { extensions, onView }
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

function StarterCue({ offer }: { offer: StarterOffer }) {
  return (
    <TeachingCue
      role="status"
      label="Tutor's starter"
      action={
        <>
          <Button type="button" variant="ghost" size="xs" onClick={offer.onDismiss}>
            Keep mine
          </Button>
          <Button type="button" variant="secondary" size="xs" onClick={offer.onReplace}>
            Replace with tutor's starter
          </Button>
        </>
      }
    >
      <span>The tutor has a starter for this. Your draft stays until you replace it.</span>
    </TeachingCue>
  )
}

const NO_NOTES: readonly MarkedNote[] = []

function DraftBody({
  draft,
  onDraftChange,
  onSend,
  sendBlockedReason,
  notes,
  onAskAboutNote,
  starterOffer,
}: Pick<
  CodeEditorPanelProps,
  | 'draft'
  | 'onDraftChange'
  | 'onSend'
  | 'sendBlockedReason'
  | 'notes'
  | 'onAskAboutNote'
  | 'starterOffer'
>) {
  const empty = draft.text.trim() === ''
  const reason = sendBlockedReason ?? (empty ? 'Write some code to send it.' : undefined)
  const editor = useNoteEditor(notes?.marked ?? NO_NOTES, {
    ...(notes === undefined ? {} : { positions: notes.positions }),
    onOpen: (id) => notes?.open(id),
    onAnchors: (anchors) => notes?.setAnchors(anchors),
    flashRequest: notes?.flashRequest,
  })
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {starterOffer === undefined ? undefined : <StarterCue offer={starterOffer} />}
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">
        <CodeEditor
          value={draft.text}
          language={draft.language}
          label="Code"
          onChange={(text) => onDraftChange({ ...draft, text })}
          extensions={editor.extensions}
          onView={editor.onView}
        />
      </div>
      {notes?.version === undefined ? undefined : (
        <CodeNotesStrip
          version={notes.version}
          notes={notes.notes}
          openId={notes.openId}
          onToggle={notes.open}
          onDismiss={notes.dismiss}
          onAsk={onAskAboutNote}
        />
      )}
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

function SentNotes({ version, noteNumber }: { version: CodeVersion; noteNumber?: number }) {
  const marked = useMemo(() => markedNotes(version.notes, version.text), [version])
  const [openId, setOpenId] = useState<string | undefined>(
    () => version.notes[(noteNumber ?? 1) - 1]?.id,
  )
  const [flashRequest] = useState<FlashRequest | undefined>(() =>
    openId === undefined || noteNumber === undefined ? undefined : { id: openId, nonce: 1 },
  )
  const editor = useNoteEditor(marked, { onOpen: setOpenId, flashRequest })
  const shown = version.notes.map((note, index) => ({
    ...note,
    number: index + 1,
    line: note.fromLine,
    stale: false,
  }))
  return (
    <>
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">
        <CodeEditor
          value={version.text}
          language={version.language}
          label="Code"
          readOnly
          extensions={editor.extensions}
          onView={editor.onView}
        />
      </div>
      <CodeNotesStrip
        version={version.version}
        notes={shown}
        openId={openId}
        onToggle={setOpenId}
      />
    </>
  )
}

function VersionBody({
  load,
  noteNumber,
  onRetry,
  onEditCopy,
}: {
  load: VersionLoad | undefined
  noteNumber?: number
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
      <SentNotes
        key={`${version.id}:${noteNumber ?? 0}`}
        version={version}
        {...(noteNumber === undefined ? {} : { noteNumber })}
      />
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
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={viewing ? 'version' : 'draft'} className="h-full min-h-0" {...fadeSwap}>
          {viewing ? (
            <VersionBody
              load={load}
              {...(props.viewingNoteNumber === undefined
                ? {}
                : { noteNumber: props.viewingNoteNumber })}
              onRetry={retry}
              onEditCopy={props.onEditCopy}
            />
          ) : (
            <DraftBody
              draft={draft}
              onDraftChange={onDraftChange}
              onSend={props.onSend}
              {...(props.sendBlockedReason === undefined
                ? {}
                : { sendBlockedReason: props.sendBlockedReason })}
              {...(props.notes === undefined ? {} : { notes: props.notes })}
              onAskAboutNote={props.onAskAboutNote}
              {...(props.starterOffer === undefined ? {} : { starterOffer: props.starterOffer })}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </ContextPanel>
  )
}
