import { Button } from '@moko/ui/components/button'
import { Textarea } from '@moko/ui/components/textarea'
import { createRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { AgentAuthSection } from '../components/agent-auth-section'
import { AgentModelPicker } from '../components/agent-model-picker'
import { ChatSidebar } from '../components/chat-sidebar'
import { ConversationView } from '../components/conversation-view'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { refreshAgentAuth } from '../lib/agent-auth'
import { createChat, deleteChat, getChat, listChats, streamChat } from '../lib/chat'
import type { ChatDetail, ChatMessage, ChatStreamHandle, ChatSummary } from '../lib/chat'
import { Route as rootRoute } from './__root'

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: Chat,
})

interface ChatErrorProps {
  message: string
  onRetry?: () => void
}

function ChatError({ message, onRetry }: ChatErrorProps) {
  return (
    <p role="alert">
      {message}
      {onRetry ? (
        <>
          {' '}
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </>
      ) : undefined}
    </p>
  )
}

interface ComposerProps {
  disabled: boolean
  draft: string
  onDraftChange: (value: string) => void
  onSubmit: (text: string) => void
}

function Composer({ disabled, draft, onDraftChange, onSubmit }: ComposerProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const text = draft.trim()
        if (text) {
          onSubmit(text)
        }
      }}
    >
      <Textarea
        aria-label="Message"
        value={draft}
        onChange={(event) => onDraftChange(event.target.value)}
      />
      <Button type="submit" disabled={disabled || draft.trim().length === 0}>
        Send
      </Button>
    </form>
  )
}

/**
 * Chat route (spec #19, ticket #85): sidecar-owned Standalone chats. The
 * sidebar creates, opens, and deletes chats for any session (including
 * logged-out / re-login); only the composer and send path require auth.
 * Selection is one server `ChatDetail` plus a transient stream and draft —
 * never authoritative GUI history. Navigation and delete are serialized
 * against in-flight detail IO and the active stream.
 *
 * @returns {React.JSX.Element} the chat page.
 */
function Chat() {
  const auth = useAgentAuthSnapshot()
  const loggedIn = auth.status === 'logged-in'

  const [chats, setChats] = useState<ChatSummary[]>([])
  const [selected, setSelected] = useState<ChatDetail | undefined>(undefined)
  const [streamText, setStreamText] = useState<string | undefined>(undefined)
  const [streaming, setStreaming] = useState(false)
  const [navBusy, setNavBusy] = useState(false)
  // Turn failures (stream) vs sidebar CRUD/nav — Retry only for turnError.
  const [turnError, setTurnError] = useState<string | undefined>(undefined)
  const [crudError, setCrudError] = useState<string | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const [pendingText, setPendingText] = useState<string | undefined>(undefined)
  const [listError, setListError] = useState<string | undefined>(undefined)

  // Generation token: chat switches and new sends invalidate in-flight
  // async completions so a slow response cannot paint on the wrong chat.
  const generationRef = useRef(0)
  const requestRef = useRef<ChatStreamHandle | undefined>(undefined)

  const busy = streaming || navBusy

  const bumpGeneration = useCallback(() => {
    generationRef.current += 1
    requestRef.current?.abort()
    requestRef.current = undefined
    setStreaming(false)
    setStreamText(undefined)
    return generationRef.current
  }, [])

  const refreshList = useCallback(async (generation?: number) => {
    try {
      const next = await listChats()
      if (generation !== undefined && generation !== generationRef.current) {
        return
      }
      setChats(next)
      setListError(undefined)
    } catch (err) {
      if (generation !== undefined && generation !== generationRef.current) {
        return
      }
      setListError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  // History is available without a signed-in account (re-login / logged-out).
  useEffect(() => {
    const generation = generationRef.current
    void refreshList(generation)
  }, [refreshList])

  const openChat = useCallback(
    async (chatId: string) => {
      if (busy) {
        return
      }
      if (selected?.chat.id === chatId) {
        return
      }
      const generation = bumpGeneration()
      setNavBusy(true)
      setCrudError(undefined)
      try {
        const detail = await getChat(chatId)
        if (generation !== generationRef.current) {
          return
        }
        setSelected(detail)
        setDraft('')
        setPendingText(undefined)
        setTurnError(undefined)
      } catch (err) {
        if (generation !== generationRef.current) {
          return
        }
        // Keep prior selected / draft / pendingText / turnError on failed nav.
        setCrudError(err instanceof Error ? err.message : String(err))
      } finally {
        if (generation === generationRef.current) {
          setNavBusy(false)
        }
      }
    },
    [bumpGeneration, busy, selected?.chat.id],
  )

  const handleNewChat = useCallback(async () => {
    if (busy) {
      return
    }
    const generation = bumpGeneration()
    setNavBusy(true)
    setCrudError(undefined)
    try {
      const created = await createChat()
      if (generation !== generationRef.current) {
        return
      }
      setChats((prev) => [created, ...prev.filter((chat) => chat.id !== created.id)])
      setSelected({ chat: created, messages: [] })
      setDraft('')
      setPendingText(undefined)
      setTurnError(undefined)
      void refreshList(generation)
    } catch (err) {
      if (generation !== generationRef.current) {
        return
      }
      setCrudError(err instanceof Error ? err.message : String(err))
    } finally {
      if (generation === generationRef.current) {
        setNavBusy(false)
      }
    }
  }, [bumpGeneration, busy, refreshList])

  const handleDeleteChat = useCallback(
    async (chatId: string) => {
      if (busy) {
        return
      }
      const wasSelected = selected?.chat.id === chatId
      const generation = wasSelected ? bumpGeneration() : generationRef.current
      setNavBusy(true)
      setCrudError(undefined)
      try {
        await deleteChat(chatId)
        if (generation !== generationRef.current) {
          return
        }
        setChats((prev) => prev.filter((chat) => chat.id !== chatId))
        if (wasSelected) {
          setSelected(undefined)
          setDraft('')
          setPendingText(undefined)
          setTurnError(undefined)
        }
        void refreshList(generation)
      } catch (err) {
        if (generation !== generationRef.current) {
          return
        }
        setCrudError(err instanceof Error ? err.message : String(err))
      } finally {
        if (generation === generationRef.current) {
          setNavBusy(false)
        }
      }
    },
    [bumpGeneration, busy, refreshList, selected?.chat.id],
  )

  const startTurn = useCallback(
    (chatId: string, text: string, generation: number) => {
      setStreaming(true)
      setStreamText('')
      setTurnError(undefined)
      setPendingText(text)
      // Optimistic user line only — server commits user+assistant atomically
      // on success; failures must not leave a phantom committed turn.
      const optimisticUser: ChatMessage = {
        role: 'user',
        text,
        createdAt: Date.now(),
      }
      setSelected((prev) =>
        prev && prev.chat.id === chatId
          ? { ...prev, messages: [...prev.messages, optimisticUser] }
          : prev,
      )

      requestRef.current = streamChat(
        { chatId, text },
        {
          onDelta: (delta) => {
            if (generation !== generationRef.current) {
              return
            }
            setStreamText((prev) => (prev ?? '') + delta)
          },
          onDone: (reply, attribution) => {
            if (generation !== generationRef.current) {
              return
            }
            requestRef.current = undefined
            const assistant: ChatMessage = {
              role: 'assistant',
              text: reply,
              createdAt: Date.now(),
              provider: attribution.provider,
              account: attribution.account,
              model: attribution.model,
            }
            setSelected((prev) => {
              if (!prev || prev.chat.id !== chatId) {
                return prev
              }
              const withoutOptimistic =
                prev.messages.length > 0 && prev.messages[prev.messages.length - 1]?.role === 'user'
                  ? prev.messages.slice(0, -1)
                  : prev.messages
              return {
                ...prev,
                messages: [
                  ...withoutOptimistic,
                  { role: 'user', text, createdAt: Date.now() },
                  assistant,
                ],
              }
            })
            setStreamText(undefined)
            setStreaming(false)
            setPendingText(undefined)
            // Do not clear draft here — user may have typed the next message
            // while the stream ran; sendMessage already cleared the sent text.
            // Refresh projection + list (title may update after the first turn).
            void getChat(chatId)
              .then((detail) => {
                if (generation !== generationRef.current) {
                  return
                }
                setSelected(detail)
                setChats((prev) => {
                  const others = prev.filter((chat) => chat.id !== detail.chat.id)
                  return [detail.chat, ...others]
                })
              })
              .catch(() => {
                // Local projection from done already stands.
              })
            void refreshList(generation)
          },
          onError: (message) => {
            // Aborted / superseded streams are dropped by generation check first.
            if (generation !== generationRef.current) {
              return
            }
            requestRef.current = undefined
            // Drop the optimistic user line — nothing was committed server-side.
            setSelected((prev) => {
              if (!prev || prev.chat.id !== chatId) {
                return prev
              }
              const messages =
                prev.messages.length > 0 && prev.messages[prev.messages.length - 1]?.role === 'user'
                  ? prev.messages.slice(0, -1)
                  : prev.messages
              return { ...prev, messages }
            })
            setStreamText(undefined)
            setStreaming(false)
            setTurnError(message)
            setDraft(text)
            // Definitive provider refresh failures surface via reLogin on status.
            void refreshAgentAuth()
          },
        },
      )
    },
    [refreshList],
  )

  const sendMessage = useCallback(
    (text: string) => {
      const chatId = selected?.chat.id
      if (chatId === undefined || busy || !loggedIn) {
        return
      }
      const generation = bumpGeneration()
      setDraft('')
      setCrudError(undefined)
      startTurn(chatId, text, generation)
    },
    [bumpGeneration, busy, loggedIn, selected?.chat.id, startTurn],
  )

  const retryTurn = useCallback(() => {
    const chatId = selected?.chat.id
    if (chatId === undefined || pendingText === undefined || busy || !loggedIn) {
      return
    }
    const generation = bumpGeneration()
    setCrudError(undefined)
    startTurn(chatId, pendingText, generation)
  }, [bumpGeneration, busy, loggedIn, pendingText, selected?.chat.id, startTurn])

  return (
    <main className="container flex min-h-0 flex-1 flex-col gap-4 p-4">
      <h1>Chat</h1>
      <div className="flex min-h-0 flex-1 flex-col gap-4 md:flex-row">
        <ChatSidebar
          chats={chats}
          selectedId={selected?.chat.id}
          disabled={busy}
          onNewChat={() => void handleNewChat()}
          onOpenChat={(chatId) => void openChat(chatId)}
          onDeleteChat={(chatId) => void handleDeleteChat(chatId)}
        />
        <section className="flex min-w-0 flex-1 flex-col gap-3" aria-label="Chat">
          {listError ? <p role="alert">{listError}</p> : undefined}
          {selected === undefined ? (
            <p className="text-muted-foreground">Select a chat or create a new one.</p>
          ) : (
            <ConversationView
              messages={selected.messages}
              streamText={streamText}
              streaming={streaming}
              accounts={auth.accounts}
            />
          )}
          {crudError ? <ChatError message={crudError} /> : undefined}
          {turnError ? <ChatError message={turnError} onRetry={retryTurn} /> : undefined}
          {loggedIn ? (
            <>
              <AgentModelPicker />
              <Composer
                disabled={selected === undefined || busy || !auth.selection}
                draft={draft}
                onDraftChange={setDraft}
                onSubmit={sendMessage}
              />
            </>
          ) : undefined}
          {!loggedIn || auth.reLogin.length > 0 ? <AgentAuthSection /> : undefined}
        </section>
      </div>
    </main>
  )
}

export { Chat }
