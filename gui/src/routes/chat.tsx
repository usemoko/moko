import { Button } from '@moko/ui/components/button'
import { Textarea } from '@moko/ui/components/textarea'
import { createRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { AgentAuthSection } from '../components/agent-auth-section'
import { AgentModelPicker } from '../components/agent-model-picker'
import { ChatSidebar } from '../components/chat-sidebar'
import { ConversationView } from '../components/conversation-view'
import { FocusRecap } from '../components/focus-recap'
import { runProjectFocusRefresh } from '../components/focus-recap-lib'
import { PracticeFocus } from '../components/practice-focus'
import { ProjectDialog } from '../components/project-dialog'
import { ProjectFocusRecap } from '../components/project-focus-recap'
import { ProjectSources } from '../components/project-sources'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import {
  accountLabel,
  getAgentAuthState,
  refreshAgentAuth,
  subscribeAgentAuth,
  type AgentAuthState,
} from '../lib/agent-auth'
import {
  applyPracticeAction,
  confirmProjectGrounding,
  createChat,
  createProject,
  deleteChat,
  deleteProject,
  draftProject,
  getChat,
  getPractice,
  listChats,
  listProjects,
  streamChat,
  updateProject,
} from '../lib/chat'
import type {
  ChatConfirmationRequiredPayload,
  ChatDetail,
  ChatGroundingUnavailablePayload,
  ChatMessage,
  ChatDiscussionReference,
  ChatRequest,
  ChatStreamHandle,
  ChatSummary,
  PracticeAction,
  PracticeProblem,
  Project,
  ProjectDraftRequest,
  ProjectPlan,
} from '../lib/chat'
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
    <div role="alert" className="flex flex-wrap items-center gap-2">
      <p>{message}</p>
      {onRetry ? (
        <Button type="button" variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      ) : undefined}
    </div>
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

/** Submitted attempt still waiting on model feedback. */
function needsFeedback(problem: PracticeProblem | null): boolean {
  return (
    problem !== null &&
    problem.status === 'submitted' &&
    (problem.attempt === undefined || problem.attempt.feedback == null)
  )
}

type ChatContinuation = { kind: 'chat'; body: ChatRequest }
type GroundingPrompt =
  | {
      kind: 'confirmation'
      payload: ChatConfirmationRequiredPayload
      continuation: ChatContinuation | { kind: 'project-focus'; project: Project }
    }
  | {
      kind: 'unavailable'
      payload: ChatGroundingUnavailablePayload
      continuation: ChatContinuation
    }

function isSelectedAccount(
  { status, selection }: AgentAuthState,
  payload: { provider: string; account: string },
): boolean {
  return (
    status === 'logged-in' &&
    selection?.provider === payload.provider &&
    selection.account === payload.account
  )
}

/**
 * Chat route (spec #19, tickets #85–#94): sidecar-owned chats, Projects in
 * the sidebar, Standalone practice Focus, and Project Sources. Selection is
 * one server ChatDetail plus transient stream/draft — never authoritative GUI
 * history. Navigation and delete stay serialized against in-flight detail IO
 * and the active stream. Practice is Standalone-only.
 *
 * @returns {React.JSX.Element} the chat page.
 */
function Chat() {
  const auth = useAgentAuthSnapshot()
  const loggedIn = auth.status === 'logged-in'

  const [chats, setChats] = useState<ChatSummary[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [selected, setSelected] = useState<ChatDetail | undefined>(undefined)
  const [streamText, setStreamText] = useState<string | undefined>(undefined)
  const [streaming, setStreaming] = useState(false)
  const [navBusy, setNavBusy] = useState(false)
  // Turn failures (stream) vs sidebar CRUD/nav — Retry only when actionable.
  const [turnError, setTurnError] = useState<string | undefined>(undefined)
  const [crudError, setCrudError] = useState<string | undefined>(undefined)
  const [draft, setDraft] = useState('')
  /** Focus claim attached to the composer; sent only with the next manual send. */
  const [discussion, setDiscussion] = useState<ChatDiscussionReference | undefined>(undefined)
  const [listError, setListError] = useState<string | undefined>(undefined)

  // Project dialog: undefined = closed; null = create; Project = edit.
  const [projectDialog, setProjectDialog] = useState<Project | null | undefined>(undefined)
  // Only set when create starts from a Standalone chat action (#93 include choice).
  const [createIncludeChat, setCreateIncludeChat] = useState<
    { id: string; title: string } | undefined
  >(undefined)
  // Dedicated Sources workspace for one Project (#94).
  const [sourcesProject, setSourcesProject] = useState<Project | undefined>(undefined)

  // Standalone practice Focus surface.
  const [focusOpen, setFocusOpen] = useState(false)
  /** Project Focus surface (#93); practice routes through practiceChatId. */
  const [projectFocus, setProjectFocus] = useState<Project | undefined>(undefined)
  const [practice, setPractice] = useState<PracticeProblem | null>(null)
  const [practiceBusy, setPracticeBusy] = useState(false)
  const [practiceLoadError, setPracticeLoadError] = useState<string | undefined>(undefined)
  const [pendingTurn, setPendingTurn] = useState<ChatRequest | undefined>(undefined)
  const [groundingPrompt, setGroundingPrompt] = useState<GroundingPrompt | undefined>(undefined)
  const [confirmingPrompt, setConfirmingPrompt] = useState<GroundingPrompt | undefined>(undefined)
  const confirmingRef = useRef<GroundingPrompt | undefined>(undefined)
  const confirming = groundingPrompt !== undefined && confirmingPrompt === groundingPrompt

  // Generation token: chat switches and new sends invalidate in-flight
  // async completions so a slow response cannot paint on the wrong chat.
  const generationRef = useRef(0)
  const requestRef = useRef<ChatStreamHandle | undefined>(undefined)
  // Practice id announced mid-stream; resolved via GET after done.
  const practiceEventIdRef = useRef<string | undefined>(undefined)
  // Help SSE / unfinished practice: reload after done without forcing Focus.
  const practiceHelpTouchRef = useRef(false)
  const practiceRef = useRef<PracticeProblem | null>(null)
  practiceRef.current = practice

  const busy = streaming || navBusy || practiceBusy
  const standaloneSelected = selected !== undefined && selected.chat.projectId == null
  const showSources = sourcesProject !== undefined
  const showProjectFocus = projectFocus !== undefined && !showSources
  const showFocus = ((focusOpen && standaloneSelected) || showProjectFocus) && !showSources
  const practiceChatId = showProjectFocus
    ? selected?.chat.projectId === projectFocus.id
      ? selected.chat.id
      : chats.find((chat) => chat.projectId === projectFocus.id)?.id
    : selected?.chat.id
  // Block sidebar nav while Focus holds an in-progress draft, or Sources is open
  // only for stream/IO — Sources allows deliberate chat/project switches.
  const sidebarNavLocked = busy || showFocus

  const bumpGeneration = useCallback(() => {
    generationRef.current += 1
    requestRef.current?.abort()
    requestRef.current = undefined
    setStreaming(false)
    setStreamText(undefined)
    practiceEventIdRef.current = undefined
    practiceHelpTouchRef.current = false
    return generationRef.current
  }, [])

  const refreshList = useCallback(async (generation?: number) => {
    try {
      const [nextChats, nextProjects] = await Promise.all([listChats(), listProjects()])
      if (generation !== undefined && generation !== generationRef.current) {
        return
      }
      setChats(nextChats)
      setProjects(nextProjects)
      setListError(undefined)
    } catch (err) {
      if (generation !== undefined && generation !== generationRef.current) {
        return
      }
      setListError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  const applyLoadedPractice = useCallback((problem: PracticeProblem | null) => {
    setPractice(problem)
    setPracticeLoadError(undefined)
    // Reopen can restore feedback retry from store without an in-memory id.
    if (needsFeedback(problem) && problem !== null) {
      setPendingTurn({ chatId: problem.chatId, action: 'feedback', problemId: problem.id })
    }
  }, [])

  const loadPracticeForChat = useCallback(
    async (chatId: string, generation: number, openFocus: boolean | Project): Promise<boolean> => {
      try {
        const problem = await getPractice(chatId)
        if (generation !== generationRef.current) {
          return false
        }
        applyLoadedPractice(problem)
        if (problem !== null && openFocus) {
          if (openFocus === true) {
            setFocusOpen(true)
          } else {
            setFocusOpen(false)
            setProjectFocus(openFocus)
          }
        }
        return true
      } catch (err) {
        if (generation !== generationRef.current) {
          return false
        }
        setPractice(null)
        setPracticeLoadError(err instanceof Error ? err.message : String(err))
        return false
      }
    },
    [applyLoadedPractice],
  )

  // History is available without a signed-in account (re-login / logged-out).
  useEffect(() => {
    const generation = generationRef.current
    void refreshList(generation)
  }, [refreshList])

  useEffect(
    () => () => {
      generationRef.current += 1
      requestRef.current?.abort()
    },
    [],
  )

  const openChat = useCallback(
    async (chatId: string, nextProjectFocus?: Project) => {
      // Focus holds an in-progress draft — leave first so nav cannot wipe it.
      if (busy || focusOpen) {
        return
      }
      // Same chat from Sources: only leave Sources; keep draft / Retry / practice.
      if (selected?.chat.id === chatId) {
        if (showSources) {
          setSourcesProject(undefined)
        }
        if (nextProjectFocus !== undefined) {
          setProjectFocus(nextProjectFocus)
        }
        return
      }
      const generation = bumpGeneration()
      setNavBusy(true)
      setCrudError(undefined)
      setSourcesProject(undefined)
      try {
        const detail = await getChat(chatId)
        if (generation !== generationRef.current) {
          return
        }
        // Commit the switch only after detail lands so a failed open keeps
        // the prior turn error, Retry target, practice, and composer draft.
        setSelected(detail)
        setDraft('')
        setDiscussion(undefined)
        setTurnError(undefined)
        setPendingTurn(undefined)
        setGroundingPrompt(undefined)
        setProjectFocus(nextProjectFocus)
        setFocusOpen(false)
        setPractice(null)
        setPracticeLoadError(undefined)
        // Load practice for Standalone and Project chats (Project Focus hosts PracticeFocus).
        await loadPracticeForChat(chatId, generation, false)
      } catch (err) {
        if (generation !== generationRef.current) {
          return
        }
        // Keep the prior selection, turn Retry, and practice on failed navigation.
        setCrudError(err instanceof Error ? err.message : String(err))
      } finally {
        if (generation === generationRef.current) {
          setNavBusy(false)
        }
      }
    },
    [bumpGeneration, busy, focusOpen, loadPracticeForChat, selected?.chat.id, showSources],
  )

  const handleNewChat = useCallback(
    async (projectId?: string, nextProjectFocus?: Project) => {
      if (busy || focusOpen) {
        return
      }
      const generation = bumpGeneration()
      setNavBusy(true)
      setCrudError(undefined)
      setSourcesProject(undefined)
      try {
        const created = await createChat(projectId)
        if (generation !== generationRef.current) {
          return
        }
        setChats((prev) => [created, ...prev.filter((chat) => chat.id !== created.id)])
        setSelected({ chat: created, messages: [] })
        setDraft('')
        setDiscussion(undefined)
        setTurnError(undefined)
        setPendingTurn(undefined)
        setGroundingPrompt(undefined)
        setProjectFocus(nextProjectFocus)
        setFocusOpen(false)
        setPractice(null)
        setPracticeLoadError(undefined)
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
    [bumpGeneration, busy, focusOpen, refreshList],
  )

  const handleDeleteChat = useCallback(
    async (chatId: string) => {
      if (busy || focusOpen) {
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
          setTurnError(undefined)
          setFocusOpen(false)
          setPractice(null)
          setPracticeLoadError(undefined)
          setPendingTurn(undefined)
          setDiscussion(undefined)
          setGroundingPrompt(undefined)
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
    [bumpGeneration, busy, focusOpen, refreshList, selected?.chat.id],
  )

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      if (busy || focusOpen) {
        return
      }
      const nestedIds = new Set(
        chats.filter((chat) => chat.projectId === projectId).map((chat) => chat.id),
      )
      const wasSelected =
        selected !== undefined &&
        (selected.chat.projectId === projectId || nestedIds.has(selected.chat.id))
      const generation = wasSelected ? bumpGeneration() : generationRef.current
      setNavBusy(true)
      setCrudError(undefined)
      try {
        await deleteProject(projectId)
        if (generation !== generationRef.current) {
          return
        }
        setProjects((prev) => prev.filter((project) => project.id !== projectId))
        setChats((prev) => prev.filter((chat) => chat.projectId !== projectId))
        if (sourcesProject?.id === projectId) {
          setSourcesProject(undefined)
        }
        if (wasSelected) {
          setSelected(undefined)
          setDraft('')
          setTurnError(undefined)
          setFocusOpen(false)
          setPractice(null)
          setPracticeLoadError(undefined)
          setPendingTurn(undefined)
          setDiscussion(undefined)
          setGroundingPrompt(undefined)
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
    [bumpGeneration, busy, chats, focusOpen, refreshList, selected, sourcesProject?.id],
  )

  const handleSaveProject = useCallback(
    async (plan: ProjectPlan, options?: { includeChatId?: string }) => {
      const editing = projectDialog
      if (editing === undefined) {
        return
      }
      if (editing === null) {
        const created = await createProject(plan, options)
        setProjects((prev) => [created, ...prev.filter((project) => project.id !== created.id)])
        if (options?.includeChatId !== undefined) {
          const chatId = options.includeChatId
          setDiscussion(undefined)
          setChats((prev) =>
            prev.map((chat) => (chat.id === chatId ? { ...chat, projectId: created.id } : chat)),
          )
          setSelected((prev) =>
            prev !== undefined && prev.chat.id === chatId
              ? { ...prev, chat: { ...prev.chat, projectId: created.id } }
              : prev,
          )
        }
      } else {
        const updated = await updateProject(editing.id, plan)
        setProjects((prev) =>
          prev.map((project) => (project.id === updated.id ? updated : project)),
        )
        if (sourcesProject?.id === updated.id) {
          setSourcesProject(updated)
        }
        if (projectFocus?.id === updated.id) {
          setProjectFocus(updated)
        }
      }
      setCreateIncludeChat(undefined)
      setProjectDialog(undefined)
      void refreshList(generationRef.current)
    },
    [projectDialog, projectFocus?.id, refreshList, sourcesProject?.id],
  )

  const handleOpenSources = useCallback(
    (project: Project) => {
      // Focus draft must not be abandoned by opening Sources.
      if (busy || confirming || focusOpen || projectFocus !== undefined) {
        return
      }
      setSourcesProject(project)
      setFocusOpen(false)
      setProjectFocus(undefined)
      setProjectDialog(undefined)
    },
    [busy, confirming, focusOpen, projectFocus],
  )

  const handleSourcesBack = useCallback(() => {
    setSourcesProject(undefined)
  }, [])

  const startTurn = useCallback(
    (body: ChatRequest, generation: number) => {
      const chatId = body.chatId
      const optimisticText = 'text' in body ? body.text : undefined
      const isPracticeTurn = 'action' in body && body.action === 'practice'
      const isFeedbackTurn = 'action' in body && body.action === 'feedback'
      const isTextTurn = optimisticText !== undefined
      // Text while unfinished practice is a help turn — refresh after done.
      const currentPractice = practiceRef.current
      const helpTurn =
        isTextTurn &&
        currentPractice !== null &&
        (currentPractice.status === 'active' || currentPractice.status === 'left')
      if (helpTurn) {
        practiceHelpTouchRef.current = true
      }

      setStreaming(true)
      setStreamText('')
      setTurnError(undefined)
      setGroundingPrompt(undefined)
      setPendingTurn(body)
      practiceEventIdRef.current = undefined

      if (optimisticText !== undefined) {
        setDraft('')
        setDiscussion(undefined)
        // Optimistic user line only — server commits user+assistant atomically
        // on success; failures must not leave a phantom committed turn.
        const optimisticUser: ChatMessage = {
          role: 'user',
          text: optimisticText,
          createdAt: Date.now(),
        }
        setSelected((prev) =>
          prev && prev.chat.id === chatId
            ? { ...prev, messages: [...prev.messages, optimisticUser] }
            : prev,
        )
      }

      const rollBackOptimisticText = (text: string) => {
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
        setDraft(text)
        setDiscussion('discussion' in body ? body.discussion : undefined)
      }

      const endGroundingGate = (prompt: GroundingPrompt) => {
        requestRef.current = undefined
        if (optimisticText !== undefined) {
          rollBackOptimisticText(optimisticText)
        }
        setGroundingPrompt(prompt)
        setFocusOpen(false)
        setProjectFocus(undefined)
        setStreamText(undefined)
        setStreaming(false)
        practiceEventIdRef.current = undefined
        practiceHelpTouchRef.current = false
      }

      requestRef.current = streamChat(body, {
        onDelta: (delta) => {
          if (generation !== generationRef.current) {
            return
          }
          setStreamText((prev) => (prev ?? '') + delta)
        },
        onPractice: (event) => {
          if (generation !== generationRef.current) {
            return
          }
          practiceEventIdRef.current = event.id
        },
        onHintOffered: (offer) => {
          if (generation !== generationRef.current) {
            return
          }
          practiceHelpTouchRef.current = true
          setPractice((prev) => {
            if (prev === null || prev.id !== offer.problemId) {
              return prev
            }
            return { ...prev, hintOffer: { id: offer.id } } as PracticeProblem
          })
        },
        onSolutionSeen: (payload) => {
          if (generation !== generationRef.current) {
            return
          }
          practiceHelpTouchRef.current = true
          void loadPracticeForChat(chatId, generation, false)
          void payload.problemId
        },
        onConfirmationRequired: (payload) => {
          if (generation !== generationRef.current) {
            return
          }
          endGroundingGate({ kind: 'confirmation', payload, continuation: { kind: 'chat', body } })
        },
        onGroundingUnavailable: (payload) => {
          if (generation !== generationRef.current) {
            return
          }
          endGroundingGate({ kind: 'unavailable', payload, continuation: { kind: 'chat', body } })
        },
        onDone: (reply, attribution, grounding) => {
          if (generation !== generationRef.current) {
            return
          }
          requestRef.current = undefined
          const assistant = {
            role: 'assistant' as const,
            text: reply,
            createdAt: Date.now(),
            provider: attribution.provider,
            account: attribution.account,
            model: attribution.model,
            // onDone projects grounding onto the assistant row until GET history.
            ...(grounding === undefined ? {} : { grounding }),
          } as ChatMessage
          setSelected((prev) => {
            if (!prev || prev.chat.id !== chatId) {
              return prev
            }
            let messages = prev.messages
            if (optimisticText !== undefined) {
              const withoutOptimistic =
                messages.length > 0 && messages[messages.length - 1]?.role === 'user'
                  ? messages.slice(0, -1)
                  : messages
              messages = [
                ...withoutOptimistic,
                { role: 'user', text: optimisticText, createdAt: Date.now() },
                assistant,
              ]
            } else if (reply.trim().length > 0) {
              // Feedback turns project assistant text without an optimistic user line.
              messages = [...messages, assistant]
            }
            return { ...prev, messages }
          })
          setGroundingPrompt(undefined)
          setStreamText(undefined)
          setStreaming(false)
          setPendingTurn(undefined)

          const openFocusAfterPractice = practiceEventIdRef.current !== undefined || isPracticeTurn
          const reloadHelp = practiceHelpTouchRef.current
          practiceEventIdRef.current = undefined
          practiceHelpTouchRef.current = false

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

          if (openFocusAfterPractice) {
            const projectId = projectFocus?.id ?? selected?.chat.projectId
            const focus =
              projectId === undefined
                ? true
                : (projects.find((project) => project.id === projectId) ?? false)
            void loadPracticeForChat(chatId, generation, focus)
          } else if (isFeedbackTurn) {
            setFocusOpen(false)
            void loadPracticeForChat(chatId, generation, false)
          } else if (reloadHelp) {
            // Clarifications / hints: refresh store state; do not move Focus.
            void loadPracticeForChat(chatId, generation, false)
          }
        },
        onError: (message) => {
          // Aborted / superseded streams are dropped by generation check first.
          if (generation !== generationRef.current) {
            return
          }
          requestRef.current = undefined
          if (optimisticText !== undefined) {
            rollBackOptimisticText(optimisticText)
          }
          // pendingTurn already names text / practice / feedback for Retry.
          setStreamText(undefined)
          setStreaming(false)
          setTurnError(message)
          practiceEventIdRef.current = undefined
          practiceHelpTouchRef.current = false
          // Definitive provider refresh failures surface via reLogin on status.
          void refreshAgentAuth()
        },
      })
    },
    [loadPracticeForChat, projectFocus?.id, projects, refreshList, selected?.chat.projectId],
  )

  const sendMessage = useCallback(
    (text: string) => {
      const chatId = selected?.chat.id
      if (chatId === undefined || busy || confirming || !loggedIn || showSources) {
        return
      }
      const generation = bumpGeneration()
      setCrudError(undefined)
      startTurn(
        {
          chatId,
          text,
          ...(discussion !== undefined ? { discussion } : {}),
        },
        generation,
      )
    },
    [
      bumpGeneration,
      busy,
      confirming,
      discussion,
      loggedIn,
      selected?.chat.id,
      showSources,
      startTurn,
    ],
  )

  const retryTurn = useCallback(() => {
    if (
      pendingTurn === undefined ||
      pendingTurn.chatId !== selected?.chat.id ||
      busy ||
      confirming ||
      !loggedIn ||
      auth.selection == null ||
      showSources
    ) {
      return
    }
    setCrudError(undefined)
    startTurn(pendingTurn, bumpGeneration())
  }, [
    auth.selection,
    bumpGeneration,
    busy,
    confirming,
    loggedIn,
    pendingTurn,
    selected?.chat.id,
    showSources,
    startTurn,
  ])

  const handleConfirmGrounding = useCallback(() => {
    const prompt = groundingPrompt
    if (
      busy ||
      prompt?.kind !== 'confirmation' ||
      confirmingRef.current === prompt ||
      selected?.chat.projectId !== prompt.payload.projectId ||
      (prompt.continuation.kind === 'chat' &&
        prompt.continuation.body.chatId !== selected.chat.id) ||
      !isSelectedAccount(getAgentAuthState(), prompt.payload)
    ) {
      return
    }
    const { payload, continuation } = prompt
    const { projectId, provider, account, dataKind } = payload
    const generation = generationRef.current
    const model = getAgentAuthState().selection?.model
    let selectionChanged = false
    const selectionMatches = () => {
      const current = getAgentAuthState()
      return isSelectedAccount(current, payload) && current.selection?.model === model
    }
    const unsubscribe = subscribeAgentAuth(() => {
      selectionChanged ||= !selectionMatches()
    })
    const stillCurrent = () =>
      generation === generationRef.current && !selectionChanged && selectionMatches()

    confirmingRef.current = prompt
    setConfirmingPrompt(prompt)
    setCrudError(undefined)
    setTurnError(undefined)
    void (async () => {
      try {
        await confirmProjectGrounding(
          projectId,
          provider,
          account,
          dataKind === 'reused-attempts' ? dataKind : undefined,
        )
        if (!stillCurrent()) {
          return
        }
        if (continuation.kind === 'chat') {
          startTurn(continuation.body, bumpGeneration())
          return
        }
        const nextPrompt = await runProjectFocusRefresh(projectId)
        if (!stillCurrent()) {
          return
        }
        if (nextPrompt !== undefined) {
          setGroundingPrompt({ ...prompt, payload: nextPrompt })
        } else {
          setGroundingPrompt(undefined)
          setProjectFocus(continuation.project)
        }
      } catch (err) {
        if (stillCurrent()) {
          setTurnError(err instanceof Error ? err.message : String(err))
        }
      } finally {
        unsubscribe()
        if (confirmingRef.current === prompt) {
          confirmingRef.current = undefined
        }
        setConfirmingPrompt((current) => (current === prompt ? undefined : current))
      }
    })()
  }, [
    bumpGeneration,
    busy,
    groundingPrompt,
    selected?.chat.id,
    selected?.chat.projectId,
    startTurn,
  ])

  const handleGeneralHelp = useCallback(() => {
    const continuation = groundingPrompt?.continuation
    if (
      busy ||
      confirming ||
      !loggedIn ||
      auth.selection == null ||
      continuation?.kind !== 'chat' ||
      continuation.body.chatId !== selected?.chat.id
    ) {
      return
    }
    // The sidecar omits only discussion evidence that needs reuse consent.
    setCrudError(undefined)
    startTurn({ ...continuation.body, grounding: 'general-help' }, bumpGeneration())
  }, [
    auth.selection,
    bumpGeneration,
    busy,
    confirming,
    groundingPrompt,
    loggedIn,
    selected?.chat.id,
    startTurn,
  ])

  const handleStartPractice = useCallback(async () => {
    let chatId = practiceChatId
    if (
      busy ||
      confirming ||
      !loggedIn ||
      auth.selection == null ||
      showSources ||
      (!standaloneSelected && !showProjectFocus)
    ) {
      return
    }
    if (chatId === undefined && projectFocus !== undefined) {
      const generation = bumpGeneration()
      setNavBusy(true)
      setCrudError(undefined)
      try {
        const created = await createChat(projectFocus.id)
        if (generation !== generationRef.current) return
        setChats((prev) => [created, ...prev.filter((chat) => chat.id !== created.id)])
        setSelected({ chat: created, messages: [] })
        setDraft('')
        setDiscussion(undefined)
        setTurnError(undefined)
        setPendingTurn(undefined)
        setGroundingPrompt(undefined)
        setPractice(null)
        setPracticeLoadError(undefined)
        void refreshList(generation)
        chatId = created.id
      } catch (err) {
        if (generation === generationRef.current) {
          setCrudError(err instanceof Error ? err.message : String(err))
        }
        return
      } finally {
        if (generation === generationRef.current) setNavBusy(false)
      }
    }
    if (chatId === undefined) return
    const generation = bumpGeneration()
    setCrudError(undefined)
    startTurn({ chatId, action: 'practice' }, generation)
  }, [
    auth.selection,
    bumpGeneration,
    busy,
    confirming,
    loggedIn,
    practiceChatId,
    projectFocus,
    refreshList,
    showProjectFocus,
    showSources,
    standaloneSelected,
    startTurn,
  ])

  const handlePracticeAction = useCallback(
    async (problemId: string, action: PracticeAction) => {
      const chatId = practiceChatId
      if (chatId === undefined || busy) {
        return
      }
      // Leave / resume / reveal / submit / help / skip hit the store only;
      // feedback is a separate model turn gated on a usable selection below.
      const generation = generationRef.current
      setPracticeBusy(true)
      setCrudError(undefined)

      try {
        const next = await applyPracticeAction(chatId, problemId, action)
        if (generation !== generationRef.current) {
          return
        }
        setPractice(next)

        if (action.action === 'leave' || action.action === 'save-draft') {
          // Get help / leave: open existing chat surface without sending.
          setFocusOpen(false)
          setProjectFocus(undefined)
          return
        }
        if (action.action === 'skip') {
          // Skip ends active practice; no fresh-problem upsell (Focus handles UI).
          setFocusOpen(true)
          return
        }
        if (
          action.action === 'resume' ||
          action.action === 'reveal' ||
          action.action === 'solution-seen'
        ) {
          setFocusOpen(true)
          return
        }
        if (action.action === 'accept-hint' || action.action === 'decline-hint') {
          // Offer lives on chat; do not yank Focus open over the draft.
          return
        }
        if (action.action === 'submit') {
          // Attempt is recorded server-side before any provider call (#87).
          setFocusOpen(false)
          setProjectFocus(undefined)
          setPracticeBusy(false)
          setPendingTurn({ chatId, action: 'feedback', problemId })
          // No model yet: leave pending feedback for retry after reconnect.
          if (!loggedIn || auth.selection == null) {
            return
          }
          const turnGeneration = bumpGeneration()
          startTurn({ chatId, action: 'feedback', problemId }, turnGeneration)
          return
        }
      } catch (err) {
        if (generation !== generationRef.current) {
          return
        }
        // Stay in Focus with local draft; never open chat on failed save-draft.
        // Route crudError only — no rethrow (hint buttons are fire-and-forget).
        setCrudError(err instanceof Error ? err.message : String(err))
      } finally {
        if (generation === generationRef.current) {
          setPracticeBusy(false)
        }
      }
    },
    [auth.selection, bumpGeneration, busy, loggedIn, practiceChatId, startTurn],
  )

  const handleOpenFocus = useCallback(() => {
    if (confirming || !standaloneSelected || showSources || projectFocus !== undefined) {
      return
    }
    setFocusOpen(true)
  }, [confirming, projectFocus, showSources, standaloneSelected])

  const handleOpenProjectFocus = useCallback(
    (project: Project) => {
      if (busy || confirming || showSources || focusOpen) {
        return
      }
      setProjectDialog(undefined)
      // Practice/help routes through a real Project chat (shared PracticeFocus).
      const preferred =
        selected?.chat.projectId === project.id
          ? selected.chat
          : chats.find((chat) => chat.projectId === project.id)
      if (preferred === undefined) {
        setProjectFocus(project)
        setPractice(null)
        setPracticeLoadError(undefined)
      } else {
        void openChat(preferred.id, project)
      }
    },
    [busy, chats, confirming, focusOpen, handleNewChat, openChat, selected?.chat, showSources],
  )

  const handleFocusBack = useCallback(() => {
    setFocusOpen(false)
    setProjectFocus(undefined)
  }, [])

  /** Discuss in chat: attach claim reference to composer; send nothing. */
  const handleDiscussClaim = useCallback((payload: { claimText: string; attemptIds: string[] }) => {
    setFocusOpen(false)
    if (payload.attemptIds.length === 0) {
      return
    }
    setDiscussion({
      scope: 'focus',
      claimText: payload.claimText,
      attemptIds: payload.attemptIds,
    })
  }, [])

  const handleDiscussProjectClaim = useCallback(
    (payload: ChatDiscussionReference) => {
      if (busy || projectFocus === undefined || selected?.chat.projectId !== projectFocus.id) {
        return
      }
      setProjectFocus(undefined)
      setFocusOpen(false)
      setGroundingPrompt(undefined)
      setTurnError(undefined)
      setDiscussion(payload)
    },
    [busy, projectFocus, selected?.chat.projectId],
  )

  const handleReuseConfirmation = useCallback(
    (payload: Extract<ChatConfirmationRequiredPayload, { dataKind: 'reused-attempts' }>) => {
      if (
        projectFocus?.id !== payload.projectId ||
        selected?.chat.projectId !== payload.projectId
      ) {
        return
      }
      setProjectFocus(undefined)
      setFocusOpen(false)
      setTurnError(undefined)
      setGroundingPrompt({
        kind: 'confirmation',
        payload,
        continuation: { kind: 'project-focus', project: projectFocus },
      })
    },
    [projectFocus, selected?.chat.projectId],
  )

  const handleRetryPracticeLoad = useCallback(() => {
    const chatId = selected?.chat.id
    if (chatId === undefined || busy) {
      return
    }
    const generation = generationRef.current
    setNavBusy(true)
    void loadPracticeForChat(chatId, generation, false).finally(() => {
      if (generation === generationRef.current) {
        setNavBusy(false)
      }
    })
  }, [busy, loadPracticeForChat, selected?.chat.id])

  // Leave/resume/reveal/submit stay usable offline; model turns need selection.
  const practiceFocusBusy = practiceBusy || navBusy || streaming
  const canUseProvider = loggedIn && auth.selection != null
  // Only mount Retry when it can actually call the provider.
  const turnRetry =
    turnError !== undefined &&
    pendingTurn !== undefined &&
    groundingPrompt === undefined &&
    canUseProvider &&
    !showSources
      ? retryTurn
      : undefined
  const showFeedbackRetry =
    needsFeedback(practice) &&
    canUseProvider &&
    !busy &&
    groundingPrompt === undefined &&
    !showSources

  const confirmationPayload =
    groundingPrompt?.kind === 'confirmation' ? groundingPrompt.payload : undefined
  const reuseConfirmation =
    confirmationPayload?.dataKind === 'reused-attempts' ? confirmationPayload : undefined
  const isFocusRefresh = groundingPrompt?.continuation.kind === 'project-focus'
  const showGroundingPrompt = !showSources && !showFocus && selected !== undefined
  const feedbackGrounding =
    groundingPrompt?.continuation.kind === 'chat' &&
    'action' in groundingPrompt.continuation.body &&
    groundingPrompt.continuation.body.action === 'feedback'

  return (
    <main className="container flex min-h-0 flex-1 flex-col gap-4 p-4">
      <h1>Chat</h1>
      <div className="flex min-h-0 flex-1 flex-col gap-4 md:flex-row">
        <ChatSidebar
          chats={chats}
          projects={projects}
          selectedId={selected?.chat.id}
          disabled={sidebarNavLocked}
          onNewChat={(projectId) => void handleNewChat(projectId)}
          onOpenChat={(chatId) => void openChat(chatId)}
          onDeleteChat={(chatId) => void handleDeleteChat(chatId)}
          onNewProject={() => {
            if (!showFocus && !showSources && projectFocus === undefined) {
              setCreateIncludeChat(undefined)
              setProjectDialog(null)
            }
          }}
          onEditProject={(project) => {
            if (!showFocus && !showSources) {
              setCreateIncludeChat(undefined)
              setProjectDialog(project)
            }
          }}
          onDeleteProject={(projectId) => void handleDeleteProject(projectId)}
          onOpenSources={handleOpenSources}
          onOpenProjectFocus={handleOpenProjectFocus}
        />
        <section
          className="flex min-w-0 flex-1 flex-col gap-3"
          aria-label={showSources ? 'Project sources' : 'Chat'}
        >
          {listError ? <p role="alert">{listError}</p> : undefined}
          {showSources && sourcesProject !== undefined ? (
            <ProjectSources
              key={sourcesProject.id}
              project={sourcesProject}
              onBack={handleSourcesBack}
            />
          ) : showFocus ? (
            <>
              {showProjectFocus && projectFocus !== undefined ? (
                <ProjectFocusRecap
                  key={projectFocus.id}
                  projectId={projectFocus.id}
                  onDiscussClaim={
                    practice?.status === 'active' ? undefined : handleDiscussProjectClaim
                  }
                  onReuseConfirmation={
                    practice?.status === 'active' ? undefined : handleReuseConfirmation
                  }
                  onResume={
                    practice?.status === 'active'
                      ? undefined
                      : (chatId) => void openChat(chatId, projectFocus)
                  }
                  onPractice={
                    practice?.status === 'active' ? undefined : () => void handleStartPractice()
                  }
                  blockedByPractice={practice?.status === 'active'}
                />
              ) : selected !== undefined ? (
                <FocusRecap
                  chatId={selected.chat.id}
                  onDiscussClaim={practice?.status === 'active' ? undefined : handleDiscussClaim}
                />
              ) : undefined}
              {!showProjectFocus || practice?.status === 'active' || practice?.status === 'left' ? (
                <PracticeFocus
                  problem={practice}
                  busy={practiceFocusBusy}
                  onStart={() => void handleStartPractice()}
                  onAction={handlePracticeAction}
                  onBack={handleFocusBack}
                />
              ) : undefined}
              {practice?.status === 'active' ? (
                <p className="text-sm text-muted-foreground">
                  Leave the problem to save your draft before discussing claims or refreshing Focus.
                </p>
              ) : undefined}
            </>
          ) : selected === undefined ? (
            <p className="text-muted-foreground">Select a chat or create a new one.</p>
          ) : (
            <>
              <ConversationView
                messages={selected.messages}
                streamText={streamText}
                streaming={streaming}
                accounts={auth.accounts}
              />
              {standaloneSelected || practice !== null ? (
                <div className="flex flex-col gap-2">
                  {practice !== null &&
                  practice.status === 'active' &&
                  practice.hintOffer !== undefined ? (
                    <section className="flex flex-wrap items-center gap-2" aria-label="Hint offer">
                      <p className="text-sm">
                        A hint is available. Accept it only if you want help on the method.
                      </p>
                      <Button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const offer = practice.hintOffer
                          if (offer === undefined) {
                            return
                          }
                          void handlePracticeAction(practice.id, {
                            action: 'accept-hint',
                            hintId: offer.id,
                          })
                        }}
                      >
                        Accept hint
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          const offer = practice.hintOffer
                          if (offer === undefined) {
                            return
                          }
                          void handlePracticeAction(practice.id, {
                            action: 'decline-hint',
                            hintId: offer.id,
                          })
                        }}
                      >
                        Decline hint
                      </Button>
                    </section>
                  ) : undefined}
                  <div className="flex flex-wrap gap-2">
                    {standaloneSelected ? (
                      <>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={handleOpenFocus}
                        >
                          {practice !== null && practice.status === 'left'
                            ? 'Resume practice'
                            : 'Practice'}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setCreateIncludeChat({
                              id: selected.chat.id,
                              title: selected.chat.title,
                            })
                            setProjectDialog(null)
                          }}
                        >
                          Start Project
                        </Button>
                      </>
                    ) : undefined}
                    {showFeedbackRetry ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          if (practice === null || !canUseProvider) {
                            return
                          }
                          const generation = bumpGeneration()
                          setCrudError(undefined)
                          startTurn(
                            {
                              chatId: selected.chat.id,
                              action: 'feedback',
                              problemId: practice.id,
                            },
                            generation,
                          )
                        }}
                      >
                        Retry feedback
                      </Button>
                    ) : undefined}
                  </div>
                </div>
              ) : undefined}
            </>
          )}
          {showGroundingPrompt && confirmationPayload !== undefined ? (
            <section
              aria-label={
                reuseConfirmation === undefined ? 'Grounding confirmation' : 'Reuse confirmation'
              }
              className="flex flex-col gap-2 rounded-md border p-3"
            >
              <p className="text-sm font-medium">
                {reuseConfirmation === undefined
                  ? `Confirm sending source excerpts to ${confirmationPayload.recipient}`
                  : `Confirm sending submitted attempts to ${confirmationPayload.recipient}`}
              </p>
              <p className="text-muted-foreground text-sm">
                {reuseConfirmation === undefined
                  ? 'Relevant source excerpts from this Project will be included with your message (data kind: source excerpts).'
                  : `Only relevant submitted attempts from ${new Intl.ListFormat('en').format(reuseConfirmation.originProjects)} will be sent: problems, responses, help received, feedback, and corrections.`}
              </p>
              <p className="text-sm">{confirmationPayload.trainingNote}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={busy || confirming || !isSelectedAccount(auth, confirmationPayload)}
                  onClick={handleConfirmGrounding}
                >
                  {isFocusRefresh ? 'Confirm and refresh Focus' : 'Confirm and send'}
                </Button>
                {isFocusRefresh ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || confirming}
                    onClick={() => {
                      setGroundingPrompt(undefined)
                      setTurnError(undefined)
                    }}
                  >
                    Cancel refresh
                  </Button>
                ) : !feedbackGrounding ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || confirming || !canUseProvider}
                    onClick={handleGeneralHelp}
                  >
                    Continue with general help
                  </Button>
                ) : undefined}
              </div>
            </section>
          ) : undefined}
          {showGroundingPrompt && groundingPrompt?.kind === 'unavailable' ? (
            <section
              aria-label="Grounding unavailable"
              className="flex flex-col gap-2 rounded-md border p-3"
            >
              <p className="text-sm font-medium">
                This account cannot receive Project source excerpts
              </p>
              {groundingPrompt.payload.eligibleAccounts.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <p className="text-muted-foreground text-sm">
                    Eligible connected accounts (switch in the model picker if you want grounded
                    help):
                  </p>
                  <ul className="text-sm">
                    {groundingPrompt.payload.eligibleAccounts.map((account) => (
                      <li key={`${account.provider}:${account.key}`}>{accountLabel(account)}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">
                  No eligible accounts are connected right now.
                </p>
              )}
              {!feedbackGrounding ? (
                <Button
                  type="button"
                  disabled={busy || !canUseProvider}
                  onClick={handleGeneralHelp}
                >
                  Continue with general help
                </Button>
              ) : undefined}
            </section>
          ) : undefined}
          {practiceLoadError ? (
            <ChatError message={practiceLoadError} onRetry={handleRetryPracticeLoad} />
          ) : undefined}
          {crudError ? <ChatError message={crudError} /> : undefined}
          {turnError ? <ChatError message={turnError} onRetry={turnRetry} /> : undefined}
          {!showFocus && !showSources && loggedIn ? (
            <>
              <AgentModelPicker />
              {discussion !== undefined ? (
                <div
                  className="flex flex-wrap items-start gap-2 rounded-md border border-border p-2 text-sm"
                  data-testid="discuss-attachment"
                >
                  <p className="min-w-0 flex-1 whitespace-pre-wrap">
                    {discussion.scope === 'project-focus'
                      ? 'Discussing Project Focus claim:'
                      : 'Discussing Focus claim:'}{' '}
                    {discussion.claimText}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setDiscussion(undefined)}
                  >
                    Remove
                  </Button>
                </div>
              ) : undefined}
              <Composer
                disabled={selected === undefined || busy || confirming || !auth.selection}
                draft={draft}
                onDraftChange={setDraft}
                onSubmit={sendMessage}
              />
            </>
          ) : undefined}
          {!showSources && (!loggedIn || auth.reLogin.length > 0) ? (
            <AgentAuthSection />
          ) : undefined}
        </section>
      </div>
      {projectDialog !== undefined ? (
        <ProjectDialog
          project={projectDialog ?? undefined}
          includeFromChat={projectDialog === null ? createIncludeChat : undefined}
          onClose={() => {
            setCreateIncludeChat(undefined)
            setProjectDialog(undefined)
          }}
          onDraft={(input: ProjectDraftRequest) => draftProject(input)}
          onSave={handleSaveProject}
        />
      ) : undefined}
    </main>
  )
}

export { Chat }
