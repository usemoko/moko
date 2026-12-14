import { useEffect } from 'react'

import { latestCodeVersion } from '../../lib/code-versions'
import { whenIdle } from '../../lib/when-idle'
import type { ChatSession } from '../chat/use-chat-session'
import { CodeEditorPanel } from './code-editor-panel'
import { preloadCodeEditor } from './lazy-code-editor'
import type { CodeWorkspace } from './use-code-workspace'

function codeSendBlockedReason(session: ChatSession): string | undefined {
  if (!session.canUseProvider) return 'Connect an account and choose a model to send code.'
  if (session.busy) return 'Wait for the reply to finish.'
  return undefined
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
  useEffect(() => whenIdle(() => preloadCodeEditor(draft.language)), [draft.language])
  const handleSend = (): void => {
    session.sendMessage(session.state.draft.trim(), undefined, {
      code: { kind: 'code', name: draft.name, language: draft.language, text: draft.text },
    })
    code.markSent()
  }
  const blocked = codeSendBlockedReason(session)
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
      onEditCopy={code.editCopy}
      {...(code.notes === undefined ? {} : { notes: code.notes })}
      onAskAboutNote={code.askAbout}
      {...(code.starter === undefined
        ? {}
        : { starterOffer: { onReplace: code.replaceWithStarter, onDismiss: code.dismissStarter } })}
    />
  )
}
