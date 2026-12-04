import { Button } from '@moko/ui/components/button'
import { createRoute, useLocation, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { ChatFooter } from '../components/chat/chat-footer'
import { ChatHeader } from '../components/chat/chat-header'
import { useChatSession } from '../components/chat/use-chat-session'
import { ContextPanel } from '../components/context-panel'
import { ConversationView } from '../components/conversation-view'
import type { CitedSource } from '../components/conversation-view'
import { TeachingPolicyPanel } from '../components/policy/teaching-policy-panel'
import { ShellSlot } from '../components/shell-slots'
import { getChat } from '../lib/chat'
import { readComposerStart, useAppNavigation } from '../lib/navigation'
import type { ChatStart } from '../lib/navigation'
import { undoTeachingNote } from '../lib/teaching-policy'
import { Route as appRoute } from './app-layout'

function validateChatSearch(search: Record<string, unknown>): ChatStart {
  const result: ChatStart = {}
  if (search.start === 'practice' || search.start === 'feedback') {
    result.start = search.start
  }
  if (typeof search.problemId === 'string') {
    result.problemId = search.problemId
  }
  if (typeof search.message === 'string') {
    result.message = search.message
  }
  return result
}

function SourcePanel({
  source,
  projectId,
  onClose,
}: {
  source?: CitedSource
  projectId?: string
  onClose: () => void
}) {
  const navigation = useAppNavigation()
  const handleOpenSources = (): void => {
    if (projectId !== undefined) {
      void navigation.sources(projectId)
    }
  }
  return (
    <ContextPanel open={source !== undefined} title="Source" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-ui">{source?.name}</p>
        {source?.page === undefined ? undefined : <p className="text-meta">Page {source.page}</p>}
        {projectId === undefined ? undefined : (
          <Button type="button" variant="secondary" size="sm" onClick={handleOpenSources}>
            Open in Sources
          </Button>
        )}
      </div>
    </ContextPanel>
  )
}

function useProjectRedirect(
  chatId: string,
  routeProjectId?: string,
  chatProjectId?: string | null,
) {
  const navigate = useNavigate()
  useEffect(() => {
    if (routeProjectId === undefined && chatProjectId != null) {
      void navigate({
        to: '/p/$projectId/chat/$chatId',
        params: { projectId: chatProjectId, chatId },
        replace: true,
      })
    }
  }, [chatId, chatProjectId, navigate, routeProjectId])
}

function ChatScreen() {
  const params = useParams({ strict: false })
  const search = useSearch({ strict: false }) as ChatStart
  const composerStart = useLocation({ select: (location) => readComposerStart(location.state) })
  const chatId = params.chatId ?? ''
  const session = useChatSession({
    chatId,
    ...(params.projectId === undefined ? {} : { projectId: params.projectId }),
    search,
    composerStart,
  })
  const [source, setSource] = useState<CitedSource | undefined>(undefined)
  const [policyOpen, setPolicyOpen] = useState(false)
  const [policyKey, setPolicyKey] = useState(0)
  const { state } = session
  useProjectRedirect(chatId, params.projectId, state.selected?.chat.projectId)
  const handleCloseSource = (): void => setSource(undefined)
  const handleOpenSource = (next: CitedSource): void => {
    setPolicyOpen(false)
    setSource(next)
  }
  const handleOpenPolicy = (): void => {
    setSource(undefined)
    setPolicyOpen(true)
  }
  const handleClosePolicy = (): void => setPolicyOpen(false)
  const handleUndoNote = (noteId: string): void => {
    void undoTeachingNote(chatId, noteId)
      .then(() => getChat(chatId))
      .then((detail) => {
        state.setSelected(detail)
        setPolicyKey((key) => key + 1)
      })
      .catch(() => {})
  }

  return (
    <>
      <ChatHeader chatId={chatId} session={session} onOpenPolicy={handleOpenPolicy} />
      {state.selected ? (
        <ConversationView
          chatId={chatId}
          messages={state.selected.messages}
          streamText={state.streamText}
          streaming={state.streaming}
          accounts={session.auth.accounts}
          onOpenSource={handleOpenSource}
          onUndoNote={handleUndoNote}
          onOpenPolicy={handleOpenPolicy}
        />
      ) : undefined}
      <ShellSlot name="footer">
        <ChatFooter session={session} />
      </ShellSlot>
      <ShellSlot name="panel">
        <SourcePanel
          source={source}
          projectId={session.ownerProjectId}
          onClose={handleCloseSource}
        />
        <TeachingPolicyPanel
          chatId={chatId}
          open={policyOpen}
          onClose={handleClosePolicy}
          refreshKey={policyKey}
        />
      </ShellSlot>
    </>
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/chat/$chatId',
  validateSearch: validateChatSearch,
  component: ChatScreen,
})

export const ProjectChatRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/p/$projectId/chat/$chatId',
  validateSearch: validateChatSearch,
  component: ChatScreen,
})

export { ChatScreen }
