import type {
  ChatAttachmentUpload,
  ChatCodeEditorOpenPayload,
  ChatCodeNotesPayload,
  ReasoningLevel,
} from '@moko/agent-contract'
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'

import { getAgentAuthState } from '../../lib/agent-auth'
import { applyPracticeAction, getChat, getPractice } from '../../lib/chat'
import type { ChatRequest, PracticeAction, PracticeProblem } from '../../lib/chat'
import { mergeInto } from '../../lib/chat-detail'
import { useAppNavigation } from '../../lib/navigation'
import type { ChatStart, ComposerStart } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { useAgentAuthSnapshot } from '../use-agent-auth/snapshot'
import { isSelectedAccount, needsFeedback, runGroundingConfirm } from './grounding'
import { runTurn } from './turn-stream'
import type { TurnActions, TurnRefs } from './turn-stream'
import { useChatState, useTurnRefs } from './use-chat-state'
import type { ChatState } from './use-chat-state'

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function useGenerations(refs: TurnRefs, state: ChatState) {
  const { setStreaming, setStreamText } = state
  return useCallback(() => {
    refs.generation.current += 1
    refs.request.current?.abort()
    refs.request.current = undefined
    setStreaming(false)
    setStreamText(undefined)
    refs.practiceEventId.current = undefined
    refs.helpTouch.current = false
    return refs.generation.current
  }, [refs, setStreaming, setStreamText])
}

function usePracticeLoader(refs: TurnRefs, state: ChatState) {
  const { setPractice, setPracticeLoadError, setPendingTurn } = state
  return useCallback(
    async (
      chatId: string,
      generation: number,
      request?: Promise<PracticeProblem | null>,
    ): Promise<PracticeProblem | null | undefined> => {
      try {
        const problem = await (request ?? getPractice(chatId))
        if (generation !== refs.generation.current) {
          return undefined
        }
        setPractice(problem)
        setPracticeLoadError(undefined)
        if (needsFeedback(problem) && problem !== null) {
          setPendingTurn({ chatId: problem.chatId, action: 'feedback', problemId: problem.id })
        }
        return problem
      } catch (err) {
        if (generation !== refs.generation.current) {
          return undefined
        }
        setPractice(null)
        setPracticeLoadError(messageOf(err))
        return undefined
      }
    },
    [refs, setPractice, setPracticeLoadError, setPendingTurn],
  )
}

function useChatLoader(
  chatId: string,
  refs: TurnRefs,
  state: ChatState,
  loadPractice: ReturnType<typeof usePracticeLoader>,
) {
  const { setSelected, setLoading, setCrudError, setPractice, setPracticeLoadError } = state
  const { setDraft, setTurnError, setPendingTurn, setGroundingPrompt } = state
  const { setSourceIds, setFiles } = state
  const { setDiscussion } = useWorkspace()
  const previousChatId = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (previousChatId.current !== undefined && previousChatId.current !== chatId) {
      setDiscussion(undefined)
    }
    previousChatId.current = chatId
    refs.generation.current += 1
    const generation = refs.generation.current
    setSelected(undefined)
    setPractice(null)
    setPracticeLoadError(undefined)
    setDraft('')
    setSourceIds([])
    setFiles([])
    setTurnError(undefined)
    setPendingTurn(undefined)
    setGroundingPrompt(undefined)
    setCrudError(undefined)
    setLoading(true)
    void (async () => {
      const practiceRequest = getPractice(chatId)
      practiceRequest.catch(() => {})
      try {
        const detail = await getChat(chatId)
        if (generation !== refs.generation.current) {
          return
        }
        setSelected(detail)
        await loadPractice(chatId, generation, practiceRequest)
      } catch (err) {
        if (generation === refs.generation.current) {
          setCrudError(messageOf(err))
        }
      } finally {
        if (generation === refs.generation.current) {
          setLoading(false)
        }
      }
    })()
    return () => {
      refs.generation.current += 1
      refs.request.current?.abort()
      refs.request.current = undefined
    }
  }, [chatId])
}

export interface CodeTurnHooks {
  dismissedNoteIds: () => string[]
  onCodeNotes: (payload: ChatCodeNotesPayload) => void
  onCodeEditorOpen: (payload: ChatCodeEditorOpenPayload) => void
}

function useTurnActions(
  state: ChatState,
  loadPractice: ReturnType<typeof usePracticeLoader>,
  openPractice: () => void,
  code: RefObject<CodeTurnHooks | undefined> | undefined,
): TurnActions {
  const workspace = useWorkspace()
  const { setSelected, setStreaming, setStreamText, appendStreamText, setTurnError } = state
  const { setGroundingPrompt, setPendingTurn, setDraft, setSourceIds, setPractice } = state
  const { setFiles } = state
  const { setDiscussion, setFiling } = workspace
  return useMemo(
    () => ({
      setSelected,
      setStreaming,
      setStreamText,
      appendStreamText,
      setTurnError,
      setGroundingPrompt,
      setPendingTurn,
      setDraft,
      setSourceIds,
      setFiles,
      setDiscussion,
      setPractice,
      loadPractice,
      openPractice,
      onFiled: setFiling,
      onCodeNotes: (payload: ChatCodeNotesPayload) => code?.current?.onCodeNotes(payload),
      onCodeEditorOpen: (payload: ChatCodeEditorOpenPayload) =>
        code?.current?.onCodeEditorOpen(payload),
    }),
    [
      setSelected,
      setStreaming,
      setStreamText,
      appendStreamText,
      setTurnError,
      setGroundingPrompt,
      setPendingTurn,
      setDraft,
      setSourceIds,
      setFiles,
      setDiscussion,
      setPractice,
      loadPractice,
      openPractice,
      setFiling,
      code,
    ],
  )
}

type CodeUpload = Extract<ChatAttachmentUpload, { kind: 'code' }>

interface SessionArgs {
  chatId: string
  projectId?: string
  search: ChatStart & { message?: string }
  composerStart?: ComposerStart
  code?: RefObject<CodeTurnHooks | undefined>
}

export function useChatSession({ chatId, projectId, search, composerStart, code }: SessionArgs) {
  const auth = useAgentAuthSnapshot()
  const workspace = useWorkspace()
  const navigation = useAppNavigation()
  const navigate = useNavigate()
  const state = useChatState()
  const refs = useTurnRefs(state.practice)
  const bumpGeneration = useGenerations(refs, state)
  const loadPractice = usePracticeLoader(refs, state)
  const { selected, practice, streaming, loading, practiceBusy, groundingPrompt } = state
  const loggedIn = auth.status === 'logged-in'
  const canUseProvider = loggedIn && auth.selection != null
  const busy = streaming || loading || practiceBusy
  const confirming = groundingPrompt !== undefined && state.confirmingPrompt === groundingPrompt
  const confirmingRef = useRef<typeof groundingPrompt>(undefined)
  const ownerProjectId = selected?.chat.projectId ?? projectId

  const openPractice = useCallback(
    () => void navigation.practice(chatId, ownerProjectId ?? undefined),
    [chatId, navigation, ownerProjectId],
  )
  const actions = useTurnActions(state, loadPractice, openPractice, code)
  useChatLoader(chatId, refs, state, loadPractice)

  const { setStreamingChatId, reload: reloadCatalog } = workspace
  const wasStreaming = useRef(false)
  useEffect(() => {
    setStreamingChatId(streaming ? chatId : undefined)
    if (wasStreaming.current && !streaming) {
      void reloadCatalog()
      const filed = workspace.filing
      if (filed?.chatId === chatId && filed.projectId !== projectId) {
        void navigation.chat(chatId, filed.projectId)
      }
    }
    wasStreaming.current = streaming
    return () => setStreamingChatId(undefined)
  }, [
    chatId,
    setStreamingChatId,
    streaming,
    reloadCatalog,
    workspace.filing,
    navigation,
    projectId,
  ])

  const startTurn = useCallback(
    (body: ChatRequest, generation: number) => runTurn(refs, actions, body, generation),
    [refs, actions],
  )

  const startedChat = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (selected?.chat.id !== chatId || loading || !canUseProvider) {
      return
    }
    const body =
      composerStart?.chatId === chatId
        ? {
            chatId,
            text: composerStart.text,
            ...(composerStart.sourceIds.length ? { sourceIds: composerStart.sourceIds } : {}),
            ...(composerStart.files?.length ? { attachments: composerStart.files } : {}),
            ...(composerStart.reasoning ? { reasoning: composerStart.reasoning } : {}),
          }
        : bodyFromSearch(chatId, search, practice)
    if (body === undefined) {
      startedChat.current = undefined
      return
    }
    if (startedChat.current === chatId || streaming) {
      return
    }
    startedChat.current = chatId
    void navigate({ search: {}, state: { composerStart: undefined }, replace: true } as never)
    startTurn(body, bumpGeneration())
  }, [
    bumpGeneration,
    canUseProvider,
    chatId,
    composerStart,
    loading,
    navigate,
    practice,
    search,
    selected,
    startTurn,
    streaming,
  ])

  const composerInput = useRef<HTMLTextAreaElement>(null)
  const { setDraft } = state
  const prefillComposer = useCallback(
    (text: string) => {
      setDraft(text)
      requestAnimationFrame(() => {
        const input = composerInput.current
        input?.focus()
        input?.setSelectionRange(text.length, text.length)
      })
    },
    [setDraft],
  )

  const withoutSources = useRef(false)
  const sendMessage = useCallback(
    (text: string, reasoning?: ReasoningLevel, extra?: { code?: CodeUpload }) => {
      const files = extra?.code === undefined ? state.files : [...state.files, extra.code]
      if (busy || confirming || !canUseProvider) {
        return
      }
      state.setCrudError(undefined)
      workspace.setFiling(undefined)
      const discussion = workspace.discussion
      const sourceIds = discussion?.scope === 'project-focus' ? [] : state.sourceIds
      const generalHelp = withoutSources.current && sourceIds.length === 0
      withoutSources.current = false
      const dismissedNoteIds = code?.current?.dismissedNoteIds() ?? []
      startTurn(
        {
          chatId,
          text,
          ...(discussion === undefined ? {} : { discussion }),
          ...(sourceIds.length ? { sourceIds } : {}),
          ...(generalHelp ? { grounding: 'general-help' as const } : {}),
          ...(files.length > 0 ? { attachments: files } : {}),
          ...(reasoning ? { reasoning } : {}),
          ...(dismissedNoteIds.length > 0 ? { codeFeedback: { dismissedNoteIds } } : {}),
        },
        bumpGeneration(),
      )
    },
    [
      bumpGeneration,
      busy,
      canUseProvider,
      chatId,
      code,
      confirming,
      startTurn,
      state,
      workspace.discussion,
      workspace.setFiling,
    ],
  )

  const retryTurn = useCallback(() => {
    const { pendingTurn } = state
    if (pendingTurn === undefined || busy || confirming || !canUseProvider) {
      return
    }
    state.setCrudError(undefined)
    startTurn(pendingTurn, bumpGeneration())
  }, [bumpGeneration, busy, canUseProvider, confirming, startTurn, state])

  const confirmGrounding = useCallback(() => {
    const prompt = groundingPrompt
    if (
      busy ||
      prompt?.kind !== 'confirmation' ||
      confirmingRef.current === prompt ||
      selected?.chat.projectId !== prompt.payload.projectId ||
      prompt.body.chatId !== selected.chat.id ||
      !isSelectedAccount(getAgentAuthState(), prompt.payload)
    ) {
      return
    }
    const generation = refs.generation.current
    confirmingRef.current = prompt
    state.setConfirmingPrompt(prompt)
    state.setCrudError(undefined)
    state.setTurnError(undefined)
    void runGroundingConfirm({
      payload: prompt.payload,
      isStale: () => generation !== refs.generation.current,
      proceed: async () => startTurn(prompt.body, bumpGeneration()),
      onError: state.setTurnError,
    }).finally(() => {
      if (confirmingRef.current === prompt) {
        confirmingRef.current = undefined
      }
      state.setConfirmingPrompt(undefined)
    })
  }, [bumpGeneration, busy, groundingPrompt, refs, selected, startTurn, state])

  const generalHelp = useCallback(() => {
    if (busy || confirming || !canUseProvider || groundingPrompt === undefined) {
      return
    }
    if (groundingPrompt.body.chatId !== selected?.chat.id) {
      return
    }
    state.setCrudError(undefined)
    if ('text' in groundingPrompt.body) {
      withoutSources.current = true
      state.setGroundingPrompt(undefined)
      state.setPendingTurn(undefined)
      state.setSourceIds([])
      state.setDraft(groundingPrompt.body.text)
      state.setFiles(groundingPrompt.body.attachments ?? [])
      return
    }
    startTurn({ ...groundingPrompt.body, grounding: 'general-help' }, bumpGeneration())
  }, [
    bumpGeneration,
    busy,
    canUseProvider,
    confirming,
    groundingPrompt,
    selected,
    startTurn,
    state,
  ])

  const hintAction = useCallback(
    async (action: PracticeAction) => {
      if (practice === null || busy) {
        return
      }
      const generation = refs.generation.current
      state.setPracticeBusy(true)
      state.setCrudError(undefined)
      try {
        const next = await applyPracticeAction(chatId, practice.id, action)
        if (generation === refs.generation.current) {
          state.setPractice(next)
        }
      } catch (err) {
        if (generation === refs.generation.current) {
          state.setCrudError(messageOf(err))
        }
      } finally {
        if (generation === refs.generation.current) {
          state.setPracticeBusy(false)
        }
      }
    },
    [busy, chatId, practice, refs, state],
  )

  const retryFeedback = useCallback(() => {
    if (practice === null || !canUseProvider || busy) {
      return
    }
    state.setCrudError(undefined)
    startTurn({ chatId, action: 'feedback', problemId: practice.id }, bumpGeneration())
  }, [bumpGeneration, busy, canUseProvider, chatId, practice, startTurn, state])

  const sendAction = useCallback(
    (action: 'practice' | 'prediction-check' | 'plan') => {
      if (busy || confirming || !canUseProvider) {
        return
      }
      state.setCrudError(undefined)
      startTurn({ chatId, action }, bumpGeneration())
    },
    [bumpGeneration, busy, canUseProvider, chatId, confirming, startTurn, state],
  )

  const retryPracticeLoad = useCallback(() => {
    if (busy) {
      return
    }
    const generation = refs.generation.current
    state.setLoading(true)
    void loadPractice(chatId, generation).finally(() => {
      if (generation === refs.generation.current) {
        state.setLoading(false)
      }
    })
  }, [busy, chatId, loadPractice, refs, state])

  const stop = useCallback(() => {
    bumpGeneration()
    state.setPendingTurn(undefined)
    void getChat(chatId)
      .then((detail) => state.setSelected(mergeInto(detail)))
      .catch(() => {})
  }, [bumpGeneration, chatId, state])

  return {
    auth,
    state,
    loggedIn,
    canUseProvider,
    busy,
    confirming,
    ownerProjectId,
    sendMessage,
    composerInput,
    prefillComposer,
    retryTurn,
    confirmGrounding,
    generalHelp,
    hintAction,
    retryFeedback,
    sendAction,
    retryPracticeLoad,
    stop,
  }
}

function bodyFromSearch(
  chatId: string,
  search: ChatStart & { message?: string },
  practice: PracticeProblem | null,
): ChatRequest | undefined {
  if (search.message !== undefined) {
    return { chatId, text: search.message }
  }
  if (search.start === 'practice') {
    return { chatId, action: 'practice' }
  }
  if (search.start === 'plan') {
    return { chatId, action: 'plan' }
  }
  if (search.start === 'feedback') {
    const problemId = search.problemId ?? practice?.id
    return problemId === undefined ? undefined : { chatId, action: 'feedback', problemId }
  }
  return undefined
}

export type ChatSession = ReturnType<typeof useChatSession>
