import type {
  ChatAttachmentUpload,
  ChatFiledPayload,
  MessageAttachment,
  TeachingNote,
} from '@moko/agent-contract'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import { refreshAgentAuth } from '../../lib/agent-auth'
import { getChat, streamChat } from '../../lib/chat'
import type {
  AdaptationNoteData,
  ChatCodeEditorOpenPayload,
  ChatCodeNotesPayload,
  ChatDetail,
  ChatDiscussionReference,
  ChatHandlers,
  ChatMessage,
  ChatRequest,
  ChatStreamHandle,
  PracticeProblem,
} from '../../lib/chat'
import { latestCodeVersion } from '../../lib/code-versions'
import type { GroundingPrompt } from './grounding'

export interface TurnRefs {
  generation: MutableRefObject<number>
  request: MutableRefObject<ChatStreamHandle | undefined>
  practiceEventId: MutableRefObject<string | undefined>
  helpTouch: MutableRefObject<boolean>
  practice: MutableRefObject<PracticeProblem | null>
}

export interface TurnActions {
  setSelected: Dispatch<SetStateAction<ChatDetail | undefined>>
  setStreaming: (value: boolean) => void
  setStreamText: (value: string | undefined) => void
  appendStreamText: (delta: string) => void
  setTurnError: (value: string | undefined) => void
  setGroundingPrompt: (value: GroundingPrompt | undefined) => void
  setPendingTurn: (value: ChatRequest | undefined) => void
  setDraft: (value: string) => void
  setSourceIds: (value: string[]) => void
  setFiles: (value: ChatAttachmentUpload[]) => void
  setDiscussion: (value: ChatDiscussionReference | undefined) => void
  setPractice: Dispatch<SetStateAction<PracticeProblem | null>>
  loadPractice: (chatId: string, generation: number) => Promise<PracticeProblem | null | undefined>
  openPractice: () => void
  refreshList: () => Promise<void>
  onFiled: (filing: ChatFiledPayload) => void
  onCodeNotes: (payload: ChatCodeNotesPayload) => void
  onCodeEditorOpen: (payload: ChatCodeEditorOpenPayload) => void
}

interface TurnState {
  refs: TurnRefs
  actions: TurnActions
  body: ChatRequest
  generation: number
  optimisticText: string | undefined
}

function optimisticAttachment(upload: ChatAttachmentUpload, version: number): MessageAttachment {
  if (upload.kind === 'code') {
    return { ...upload, codeVersionId: '', version }
  }
  return { name: upload.name, kind: upload.kind, text: '' }
}

function optimisticMessage(body: ChatRequest, text: string, prior: ChatMessage[]): ChatMessage {
  const uploads = 'attachments' in body ? (body.attachments ?? []) : []
  const nextVersion = latestCodeVersion(prior) + 1
  return {
    role: 'user',
    text,
    createdAt: Date.now(),
    ...(uploads.length > 0
      ? { attachments: uploads.map((upload) => optimisticAttachment(upload, nextVersion)) }
      : {}),
  }
}

function dropTrailingUser(messages: ChatMessage[]): ChatMessage[] {
  const last = messages.at(-1)
  return last?.role === 'user' ? messages.slice(0, -1) : messages
}

function clearTurnRefs(refs: TurnRefs): void {
  refs.practiceEventId.current = undefined
  refs.helpTouch.current = false
}

function beginTurn({ refs, actions, body, optimisticText }: TurnState): void {
  const helpTurn =
    optimisticText !== undefined &&
    (refs.practice.current?.status === 'active' || refs.practice.current?.status === 'left')
  if (helpTurn) {
    refs.helpTouch.current = true
  }
  actions.setStreaming(true)
  actions.setStreamText('')
  actions.setTurnError(undefined)
  actions.setGroundingPrompt(undefined)
  actions.setPendingTurn(body)
  refs.practiceEventId.current = undefined
  if (optimisticText === undefined) {
    return
  }
  actions.setDraft('')
  actions.setSourceIds([])
  actions.setFiles([])
  actions.setDiscussion(undefined)
  actions.setSelected((prev) =>
    prev?.chat.id === body.chatId
      ? {
          ...prev,
          messages: [...prev.messages, optimisticMessage(body, optimisticText, prev.messages)],
        }
      : prev,
  )
}

function rollBack({ actions, body, optimisticText }: TurnState): void {
  if (optimisticText === undefined) {
    return
  }
  actions.setSelected((prev) =>
    prev?.chat.id === body.chatId ? { ...prev, messages: dropTrailingUser(prev.messages) } : prev,
  )
  actions.setDraft(optimisticText)
  actions.setSourceIds('sourceIds' in body ? (body.sourceIds ?? []) : [])
  actions.setFiles(
    'attachments' in body
      ? (body.attachments ?? []).filter((attachment) => attachment.kind !== 'code')
      : [],
  )
  actions.setDiscussion('discussion' in body ? body.discussion : undefined)
}

function endGate(state: TurnState, prompt: GroundingPrompt): void {
  const { refs, actions } = state
  refs.request.current = undefined
  rollBack(state)
  actions.setGroundingPrompt(prompt)
  actions.setStreamText(undefined)
  actions.setStreaming(false)
  clearTurnRefs(refs)
}

function finishTurn(state: TurnState, reply: string, assistant: ChatMessage): void {
  const { refs, actions, body, optimisticText } = state
  refs.request.current = undefined
  actions.setSelected((prev) => {
    if (prev?.chat.id !== body.chatId) {
      return prev
    }
    if (optimisticText !== undefined) {
      const prior = dropTrailingUser(prev.messages)
      const userMessage = optimisticMessage(body, optimisticText, prior)
      return { ...prev, messages: [...prior, userMessage, assistant] }
    }
    return reply.trim().length > 0 ? { ...prev, messages: [...prev.messages, assistant] } : prev
  })
  actions.setGroundingPrompt(undefined)
  actions.setStreamText(undefined)
  actions.setStreaming(false)
  actions.setPendingTurn(undefined)
}

async function syncAfterTurn(state: TurnState): Promise<void> {
  const { refs, actions, body, generation } = state
  try {
    const detail = await getChat(body.chatId)
    if (generation === refs.generation.current) {
      actions.setSelected(detail)
    }
  } catch {
    return
  }
}

function followUp(state: TurnState): void {
  const { refs, actions, body, generation } = state
  const isPractice = 'action' in body && body.action === 'practice'
  const openPractice = refs.practiceEventId.current !== undefined || isPractice
  const reloadHelp = refs.helpTouch.current
  clearTurnRefs(refs)
  void syncAfterTurn(state)
  void actions.refreshList()
  if (openPractice) {
    void actions.loadPractice(body.chatId, generation).then((problem) => {
      if (problem !== null && problem !== undefined) {
        actions.openPractice()
      }
    })
  } else if (('action' in body && body.action === 'feedback') || reloadHelp) {
    void actions.loadPractice(body.chatId, generation)
  }
}

function buildHandlers(state: TurnState): ChatHandlers {
  const { refs, actions, body, generation } = state
  const current = (): boolean => generation === refs.generation.current
  const notes: TeachingNote[] = []
  const adaptations: AdaptationNoteData[] = []
  return {
    onNoted: (payload) => {
      if (current()) {
        notes.push(payload)
      }
    },
    onFiled: (filing) => {
      if (current()) actions.onFiled(filing)
    },
    onCodeNotes: (payload) => {
      if (current()) actions.onCodeNotes(payload)
    },
    onCodeEditorOpen: (payload) => {
      if (current()) actions.onCodeEditorOpen(payload)
    },
    onAdaptation: (note) => {
      if (current()) {
        adaptations.push(note)
      }
    },
    onDelta: (delta) => {
      if (current()) {
        actions.appendStreamText(delta)
      }
    },
    onPractice: (event) => {
      if (current()) {
        refs.practiceEventId.current = event.id
      }
    },
    onHintOffered: (offer) => {
      if (!current()) {
        return
      }
      refs.helpTouch.current = true
      actions.setPractice((prev) =>
        prev === null || prev.id !== offer.problemId
          ? prev
          : ({ ...prev, hintOffer: { id: offer.id } } as PracticeProblem),
      )
    },
    onSolutionSeen: () => {
      if (current()) {
        refs.helpTouch.current = true
        void actions.loadPractice(body.chatId, generation)
      }
    },
    onConfirmationRequired: (payload) => {
      if (current()) {
        endGate(state, { kind: 'confirmation', payload, body })
      }
    },
    onGroundingUnavailable: (payload) => {
      if (current()) {
        endGate(state, { kind: 'unavailable', payload, body })
      }
    },
    onDone: (reply, attribution, grounding) => {
      if (!current()) {
        return
      }
      const assistant = {
        role: 'assistant' as const,
        text: reply,
        createdAt: Date.now(),
        provider: attribution.provider,
        account: attribution.account,
        model: attribution.model,
        ...(grounding === undefined ? {} : { grounding }),
        ...(notes.length === 0 ? {} : { notes }),
        ...(adaptations.length === 0 ? {} : { adaptations }),
      } as ChatMessage
      finishTurn(state, reply, assistant)
      followUp(state)
    },
    onError: (message) => {
      if (!current()) {
        return
      }
      refs.request.current = undefined
      rollBack(state)
      actions.setStreamText(undefined)
      actions.setStreaming(false)
      actions.setTurnError(message)
      clearTurnRefs(refs)
      void refreshAgentAuth()
    },
  }
}

export function runTurn(
  refs: TurnRefs,
  actions: TurnActions,
  body: ChatRequest,
  generation: number,
): void {
  const state: TurnState = {
    refs,
    actions,
    body,
    generation,
    optimisticText: 'text' in body ? body.text : undefined,
  }
  beginTurn(state)
  refs.request.current = streamChat(body, buildHandlers(state))
}
