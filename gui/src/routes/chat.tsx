import { Button } from '@moko/ui/components/button'
import { createRoute, useLocation, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { ChatFooter } from '../components/chat/chat-footer'
import { ChatHeader } from '../components/chat/chat-header'
import {
  EmptyChatBackdrop,
  EmptyChatGreeting,
  useDiscardWhenEmpty,
} from '../components/chat/empty-chat'
import { useChatSession } from '../components/chat/use-chat-session'
import { ContextPanel } from '../components/context-panel'
import { ConversationView } from '../components/conversation-view'
import type { CitedSource } from '../components/conversation-view'
import { loadFocusAttempt, loadProjectAttempt } from '../components/focus-recap-lib'
import { AttemptInspectPanel } from '../components/focus/attempt-inspect-panel'
import { useAttemptInspection } from '../components/focus/use-attempt-inspection'
import { SUGGESTIONS } from '../components/home/suggestions'
import { TeachingPolicyPanel } from '../components/policy/teaching-policy-panel'
import { ShellSlot } from '../components/shell-slots'
import { getChat } from '../lib/chat'
import { readComposerStart, useAppNavigation } from '../lib/navigation'
import type { ChatStart } from '../lib/navigation'
import { undoTeachingNote } from '../lib/teaching-policy'
import { useWorkspace } from '../lib/workspace'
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
  const projectId = state.selected?.chat.projectId ?? params.projectId ?? undefined
  const inspect = useAttemptInspection((attemptId) =>
    projectId == null
      ? loadFocusAttempt(chatId, attemptId)
      : loadProjectAttempt(projectId, attemptId),
  )
  const handleCloseSource = (): void => setSource(undefined)
  const handleOpenSource = (next: CitedSource): void => {
    setPolicyOpen(false)
    inspect.handleClose()
    setSource(next)
  }
  const handleOpenPolicy = (): void => {
    setSource(undefined)
    inspect.handleClose()
    setPolicyOpen(true)
  }
  const handleClosePolicy = (): void => setPolicyOpen(false)
  const handleInspectAttempt = (attemptId: string, ordinal: number): void => {
    setSource(undefined)
    setPolicyOpen(false)
    void inspect.handleOpen(attemptId, ordinal, undefined)
  }
  const handleUndoNote = async (noteId: string): Promise<void> => {
    await undoTeachingNote(chatId, noteId)
    state.setSelected(await getChat(chatId))
    setPolicyKey((key) => key + 1)
  }
  const { filing, projects } = useWorkspace()
  const selected = state.selected
  const loaded =
    selected === undefined
      ? undefined
      : {
          id: selected.chat.id,
          empty:
            selected.messages.length === 0 &&
            !state.streaming &&
            state.pendingTurn === undefined &&
            state.practice == null,
        }
  const empty =
    loaded?.id === chatId &&
    loaded.empty &&
    composerStart?.chatId !== chatId &&
    search.start === undefined
  useDiscardWhenEmpty(chatId, loaded)
  const handleSuggestPathChange = (): void => {
    state.setDraft('About the suggested path: ')
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')
      input?.focus()
      input?.setSelectionRange(input.value.length, input.value.length)
    })
  }
  const chatProject = projects.find((project) => project.id === selected?.chat.projectId)
  const proposal =
    chatProject?.pathProposal === undefined
      ? undefined
      : { projectId: chatProject.id, proposal: chatProject.pathProposal }
  const handleNoteChosen = async (): Promise<void> => {
    state.setSelected(await getChat(chatId))
    setPolicyKey((key) => key + 1)
  }

  return (
    <>
      <EmptyChatBackdrop shown={empty} />
      <ChatHeader chatId={chatId} session={session} empty={empty} onOpenPolicy={handleOpenPolicy} />
      {empty ? (
        <EmptyChatGreeting />
      ) : state.selected ? (
        <ConversationView
          chatId={chatId}
          messages={state.selected.messages}
          streamText={state.streamText}
          streaming={state.streaming}
          accounts={session.auth.accounts}
          onOpenSource={handleOpenSource}
          onUndoNote={handleUndoNote}
          onNoteChosen={handleNoteChosen}
          onOpenPolicy={handleOpenPolicy}
          onInspectAttempt={handleInspectAttempt}
          onResend={session.sendMessage}
          {...(filing === undefined ? {} : { filing })}
          {...(proposal === undefined ? {} : { pathProposal: proposal })}
          onSuggestPathChange={handleSuggestPathChange}
        />
      ) : undefined}
      <ShellSlot name="footer">
        <ChatFooter session={session} suggestions={empty ? SUGGESTIONS : []} />
      </ShellSlot>
      <ShellSlot name="panel">
        <SourcePanel
          source={source}
          projectId={session.ownerProjectId}
          onClose={handleCloseSource}
        />
        <TeachingPolicyPanel
          scope={{ kind: 'chat', chatId }}
          open={policyOpen}
          onClose={handleClosePolicy}
          refreshKey={policyKey}
          {...(chatProject === undefined ? {} : { project: chatProject })}
        />
      </ShellSlot>
      <AttemptInspectPanel inspection={inspect.inspection} onClose={inspect.handleClose} />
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
