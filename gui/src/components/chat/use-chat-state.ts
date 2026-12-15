import type { ChatAttachmentUpload } from '@moko/agent-contract'
import { useMemo, useRef, useState } from 'react'

import type { ChatDetail, ChatRequest, ChatStreamHandle, PracticeProblem } from '../../lib/chat'
import type { GroundingPrompt } from './grounding'
import { createStreamTextStore } from './stream-text-store'
import type { TurnRefs } from './turn-stream'

export function useChatState() {
  const [selected, setSelected] = useState<ChatDetail | undefined>(undefined)
  const [stream] = useState(createStreamTextStore)
  const [streaming, setStreaming] = useState(false)
  const [loading, setLoading] = useState(false)
  const [turnError, setTurnError] = useState<string | undefined>(undefined)
  const [crudError, setCrudError] = useState<string | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const [sourceIds, setSourceIds] = useState<string[]>([])
  const [files, setFiles] = useState<ChatAttachmentUpload[]>([])
  const [practice, setPractice] = useState<PracticeProblem | null>(null)
  const [practiceBusy, setPracticeBusy] = useState(false)
  const [practiceLoadError, setPracticeLoadError] = useState<string | undefined>(undefined)
  const [pendingTurn, setPendingTurn] = useState<ChatRequest | undefined>(undefined)
  const [groundingPrompt, setGroundingPrompt] = useState<GroundingPrompt | undefined>(undefined)
  const [confirmingPrompt, setConfirmingPrompt] = useState<GroundingPrompt | undefined>(undefined)
  return {
    selected,
    setSelected,
    stream,
    setStreamText: stream.set,
    appendStreamText: stream.append,
    streaming,
    setStreaming,
    loading,
    setLoading,
    turnError,
    setTurnError,
    crudError,
    setCrudError,
    draft,
    setDraft,
    sourceIds,
    setSourceIds,
    files,
    setFiles,
    practice,
    setPractice,
    practiceBusy,
    setPracticeBusy,
    practiceLoadError,
    setPracticeLoadError,
    pendingTurn,
    setPendingTurn,
    groundingPrompt,
    setGroundingPrompt,
    confirmingPrompt,
    setConfirmingPrompt,
  }
}

export type ChatState = ReturnType<typeof useChatState>

export function useTurnRefs(practice: PracticeProblem | null): TurnRefs {
  const generation = useRef(0)
  const request = useRef<ChatStreamHandle | undefined>(undefined)
  const practiceEventId = useRef<string | undefined>(undefined)
  const helpTouch = useRef(false)
  const practiceRef = useRef<PracticeProblem | null>(null)
  practiceRef.current = practice
  return useMemo(
    () => ({ generation, request, practiceEventId, helpTouch, practice: practiceRef }),
    [],
  )
}
