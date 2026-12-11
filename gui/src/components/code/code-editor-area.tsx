import { latestCodeVersion } from '../../lib/code-versions'
import type { ChatSession } from '../chat/use-chat-session'
import { CodeEditorPanel } from './code-editor-panel'
import type { PanelNotes } from './code-editor-panel'
import type { CodeWorkspace } from './use-code-workspace'

function codeSendBlockedReason(session: ChatSession): string | undefined {
  if (!session.canUseProvider) return 'Connect an account and choose a model to send code.'
  if (session.busy) return 'Wait for the reply to finish.'
  return undefined
}

function panelNotes(code: CodeWorkspace): PanelNotes | undefined {
  const { notes } = code
  if (notes.version === undefined || notes.notes.length === 0) return undefined
  return {
    version: notes.version,
    notes: notes.notes,
    marked: notes.marked,
    positions: notes.positions,
    openId: notes.openId,
    flashRequest: notes.flashRequest,
    onToggle: notes.open,
    onDismiss: notes.dismiss,
    onAsk: code.askAbout,
    onAnchors: notes.setAnchors,
  }
}

export function CodeEditorArea({
  chatId,
  session,
  code,
  open,
  onClose,
}: {
  chatId: string
  session: ChatSession
  code: CodeWorkspace
  open: boolean
  onClose: () => void
}) {
  const { draft } = code
  const handleSend = (): void => {
    session.sendMessage(session.state.draft.trim(), undefined, {
      code: { kind: 'code', name: draft.name, language: draft.language, text: draft.text },
    })
  }
  const blocked = codeSendBlockedReason(session)
  const notes = panelNotes(code)
  return (
    <CodeEditorPanel
      chatId={chatId}
      open={open}
      onClose={onClose}
      draft={draft}
      onDraftChange={code.setDraft}
      onClear={code.clear}
      latestVersion={latestCodeVersion(session.state.selected?.messages)}
      onSend={handleSend}
      {...(blocked === undefined ? {} : { sendBlockedReason: blocked })}
      {...(code.viewing === undefined ? {} : { viewingVersionId: code.viewing.id })}
      {...(code.viewing?.noteNumber === undefined
        ? {}
        : { viewingNoteNumber: code.viewing.noteNumber })}
      onBackToDraft={code.closeVersion}
      {...(notes === undefined ? {} : { notes })}
      {...(code.starter === undefined
        ? {}
        : { starterOffer: { onReplace: code.replaceWithStarter, onDismiss: code.dismissStarter } })}
    />
  )
}
