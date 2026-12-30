import {
  AdaptationNote,
  ChatEvent,
  ChatSummary,
  PracticeProblem,
  Project,
  ProjectPlan,
  type ChatCodeEditorOpenPayload,
  type ChatCodeNotesPayload,
  type ChatConfirmationRequiredPayload,
  type ChatDoneGrounding,
  type ChatGroundingUnavailablePayload,
} from '@moko/agent-contract'
import type {
  ChatDetail,
  ChatFiledPayload,
  ChatMessage,
  ChatDiscussionReference,
  ChatRequest,
  MarkAction,
  PathDecision,
  PathMarkRequest,
  PracticeAction,
  ProjectCreateRequest,
  ProjectDraftRequest,
  TeachingNote,
} from '@moko/agent-contract'

import type { ActiveModelSelection } from './agent-auth/state'
import { agentClient, ensureOk, readChecked, readJson, sidecarError } from './agent-client'
import { readSse } from './sse'
import type { SseEvent } from './sse'

interface ChatHandlers {
  onDelta: (text: string) => void
  onPractice?: (problem: { id: string; statement: string }) => void
  onHintOffered?: (offer: { problemId: string; id: string }) => void
  onSolutionSeen?: (payload: { problemId: string }) => void
  onAdaptation?: (note: AdaptationNote) => void
  onNoted?: (note: TeachingNote) => void
  onFiled?: (filing: ChatFiledPayload) => void
  onCodeNotes?: (payload: ChatCodeNotesPayload) => void
  onCodeEditorOpen?: (payload: ChatCodeEditorOpenPayload) => void
  onConfirmationRequired?: (payload: ChatConfirmationRequiredPayload) => void
  onGroundingUnavailable?: (payload: ChatGroundingUnavailablePayload) => void
  onDone: (text: string, attribution: ActiveModelSelection, grounding?: ChatDoneGrounding) => void
  onError: (message: string) => void
}

interface ChatStreamHandle {
  abort: () => void
}

async function consumeChatStream(
  body: ReadableStream | null,
  handlers: ChatHandlers,
): Promise<void> {
  if (body === null) {
    handlers.onError('chat stream ended without a terminal event')
    return
  }
  for await (const event of readSse(body)) {
    if (handleChatEvent(event, handlers)) {
      return
    }
  }
  handlers.onError('chat stream ended without a terminal event')
}

function handleChatEvent(event: SseEvent, handlers: ChatHandlers): boolean {
  const decoded = ChatEvent.assert({ event: event.event, data: JSON.parse(event.data) })
  switch (decoded.event) {
    case 'delta':
      handlers.onDelta(decoded.data.text)
      return false
    case 'practice':
      handlers.onPractice?.(decoded.data)
      return false
    case 'hint-offered':
      handlers.onHintOffered?.(decoded.data)
      return false
    case 'solution-seen':
      handlers.onSolutionSeen?.(decoded.data)
      return false
    case 'adaptation':
      handlers.onAdaptation?.(decoded.data)
      return false
    case 'noted':
      handlers.onNoted?.(decoded.data)
      return false
    case 'filed':
      handlers.onFiled?.(decoded.data)
      return false
    case 'code-notes':
      handlers.onCodeNotes?.(decoded.data)
      return false
    case 'code-editor-open':
      handlers.onCodeEditorOpen?.(decoded.data)
      return false
    case 'path-proposed':
      return false
    case 'confirmation-required':
      handlers.onConfirmationRequired?.(decoded.data)
      return true
    case 'grounding-unavailable':
      handlers.onGroundingUnavailable?.(decoded.data)
      return true
    case 'done':
      handlers.onDone(
        decoded.data.text,
        {
          provider: decoded.data.provider,
          account: decoded.data.account,
          model: decoded.data.model,
        },
        decoded.data.grounding,
      )
      return true
    case 'error':
      handlers.onError(decoded.data.message)
      return true
    default: {
      const exhaustive: never = decoded
      throw new Error(`unknown chat event: ${JSON.stringify(exhaustive)}`)
    }
  }
}

function chatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') {
    return 'Chat request aborted'
  }
  return error instanceof Error ? error.message : String(error)
}

async function runChat(
  body: ChatRequest,
  handlers: ChatHandlers,
  signal: AbortSignal,
): Promise<void> {
  const response = await ensureOk(agentClient.chat.$post({ json: body }, { init: { signal } }))
  await consumeChatStream(response.body, handlers)
}

async function runChatSafely(
  body: ChatRequest,
  handlers: ChatHandlers,
  signal: AbortSignal,
): Promise<void> {
  try {
    await runChat(body, handlers, signal)
  } catch (error) {
    handlers.onError(chatErrorMessage(error))
  }
}

function streamChat(body: ChatRequest, handlers: ChatHandlers): ChatStreamHandle {
  const controller = new AbortController()
  void runChatSafely(body, handlers, controller.signal)
  return { abort: () => controller.abort() }
}

async function listChats(): Promise<ChatSummary[]> {
  const body = await readJson(agentClient.chats.$get())
  return body.chats
}

async function createChat(projectId?: string, milestoneId?: string): Promise<ChatSummary> {
  if (projectId === undefined) {
    return readJson(agentClient.chats.$post())
  }
  const response = await agentClient.projects[':projectId'].chats.$post({
    param: { projectId },
    json: milestoneId === undefined ? {} : { milestoneId },
  })
  if (response.status !== 201) throw await sidecarError(response)
  return ChatSummary.assert(await response.json())
}

async function setChatMilestone(chatId: string, milestoneId: string | null): Promise<ChatSummary> {
  const response = await agentClient.chats[':chatId'].milestone.$patch({
    param: { chatId },
    json: { milestoneId },
  })
  if (response.status !== 200) throw await sidecarError(response)
  return ChatSummary.assert(await response.json())
}

async function getChat(chatId: string): Promise<ChatDetail> {
  const response = await agentClient.chats[':chatId'].$get({ param: { chatId } })
  if (response.status !== 200) {
    throw await sidecarError(response)
  }
  return response.json()
}

async function deleteChat(chatId: string): Promise<void> {
  await ensureOk(agentClient.chats[':chatId'].$delete({ param: { chatId } }))
}

async function listProjects(): Promise<Project[]> {
  const body = await readJson(agentClient.projects.$get())
  return body.projects
}

async function draftProject(input: ProjectDraftRequest): Promise<ProjectPlan> {
  const response = await agentClient.projects.draft.$post({ json: input })
  if (!response.ok) throw await sidecarError(response)
  return ProjectPlan.assert(await response.json())
}

async function createProject(
  plan: ProjectPlan,
  options?: { includeChatId?: string },
): Promise<Project> {
  const body: ProjectCreateRequest =
    options?.includeChatId === undefined ? plan : { ...plan, includeChatId: options.includeChatId }
  const response = await agentClient.projects.$post({ json: body })
  if (!response.ok) throw await sidecarError(response)
  return Project.assert(await response.json())
}

async function moveChat(chatId: string, projectId: string | null): Promise<ChatSummary> {
  const response = await agentClient.chats[':chatId'].$patch({
    param: { chatId },
    json: { projectId },
  })
  if (response.status !== 200) throw await sidecarError(response)
  return response.json()
}

async function setChatThread(chatId: string, thread: string | null): Promise<ChatSummary> {
  const response = await agentClient.chats[':chatId'].thread.$patch({
    param: { chatId },
    json: { thread },
  })
  if (response.status !== 200) throw await sidecarError(response)
  return ChatSummary.assert(await response.json())
}

async function updateProject(projectId: string, plan: ProjectPlan): Promise<Project> {
  const response = await agentClient.projects[':projectId'].$patch({
    param: { projectId },
    json: plan,
  })
  if (!response.ok) throw await sidecarError(response)
  return Project.assert(await response.json())
}

async function decidePathProposal(
  projectId: string,
  proposalId: string,
  decision: PathDecision,
): Promise<Project> {
  const route = agentClient.projects[':projectId']['path-proposal'][decision]
  const response = await route.$post({ param: { projectId }, json: { proposalId } })
  if (!response.ok) throw await sidecarError(response)
  return Project.assert(await response.json())
}

async function switchToSimplePath(
  projectId: string,
  steps: { path?: string[]; nextStep?: string | null },
): Promise<Project> {
  const route = agentClient.projects[':projectId'].path.simple
  const response = await route.$post({ param: { projectId }, json: steps })
  if (!response.ok) throw await sidecarError(response)
  return Project.assert(await response.json())
}

async function updateDirection(
  projectId: string,
  graph: NonNullable<Project['graph']>,
): Promise<Project> {
  const response = await agentClient.projects[':projectId'].direction.$put({
    param: { projectId },
    json: graph,
  })
  if (!response.ok) throw await sidecarError(response)
  return Project.assert(await response.json())
}

async function markPath(
  projectId: string,
  action: MarkAction,
  target: PathMarkRequest,
): Promise<Project> {
  const route = agentClient.projects[':projectId']['path-marks'][action]
  const response = await route.$post({ param: { projectId }, json: target })
  if (!response.ok) throw await sidecarError(response)
  return Project.assert(await response.json())
}

async function deleteProject(projectId: string): Promise<void> {
  await ensureOk(agentClient.projects[':projectId'].$delete({ param: { projectId } }))
}

async function confirmProjectGrounding(
  projectId: string,
  provider: string,
  account: string,
  dataKind?: ChatConfirmationRequiredPayload['dataKind'],
): Promise<void> {
  await ensureOk(
    agentClient.projects[':projectId']['grounding-confirmations'].$post({
      param: { projectId },
      json: { provider, account, ...(dataKind === undefined ? {} : { dataKind }) },
    }),
  )
}

async function getPractice(chatId: string): Promise<PracticeProblem | null> {
  const response = await agentClient.chats[':chatId'].practice.$get({ param: { chatId } })
  if (response.status !== 200) throw await sidecarError(response)
  return (await response.json()).problem
}

function undoAdaptation(chatId: string, noteId: string): Promise<AdaptationNote> {
  return readChecked(
    agentClient.chats[':chatId'].adaptations[':noteId'].undo.$post({ param: { chatId, noteId } }),
    AdaptationNote,
  )
}

async function applyPracticeAction(
  chatId: string,
  problemId: string,
  action: PracticeAction,
): Promise<PracticeProblem> {
  const response = await agentClient.chats[':chatId'].practice[':problemId'].$post({
    param: { chatId, problemId },
    json: action,
  })
  if (!response.ok) throw await sidecarError(response)
  return PracticeProblem.assert(await response.json())
}

export {
  applyPracticeAction,
  confirmProjectGrounding,
  createChat,
  createProject,
  decidePathProposal,
  moveChat,
  setChatThread,
  deleteChat,
  deleteProject,
  draftProject,
  getChat,
  getPractice,
  listChats,
  listProjects,
  setChatMilestone,
  streamChat,
  undoAdaptation,
  updateProject,
  updateDirection,
  switchToSimplePath,
  markPath,
  type AdaptationNote as AdaptationNoteData,
  type ChatCodeEditorOpenPayload,
  type ChatCodeNotesPayload,
  type ChatConfirmationRequiredPayload,
  type ChatDetail,
  type ChatDoneGrounding,
  type ChatGroundingUnavailablePayload,
  type ChatHandlers,
  type ChatMessage,
  type ChatDiscussionReference,
  type ChatRequest,
  type ChatStreamHandle,
  type ChatSummary,
  type PracticeAction,
  type PracticeProblem,
  type Project,
  type ProjectDraftRequest,
  type ProjectPlan,
}
