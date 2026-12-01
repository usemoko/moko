import {
  ChatEvent,
  PracticeProblem,
  Project,
  ProjectCreateRequest,
  ProjectPlan,
  type ChatConfirmationRequiredPayload,
  type ChatDoneGrounding,
  type ChatGroundingUnavailablePayload,
} from '@moko/agent-contract'
import type {
  ChatDetail,
  ChatMessage,
  ChatDiscussionReference,
  ChatRequest,
  ChatSummary,
  PracticeAction,
  ProjectDraftRequest,
} from '@moko/agent-contract'

import type { ActiveModelSelection } from './agent-auth/state'
import { agentClient, ensureOk, readJson, sidecarError } from './agent-client'
import { readSse } from './sse'
import type { SseEvent } from './sse'

/**
 * Chat client (spec #19, tickets #85–#94, #97): typed `hc` transport for
 * sidecar-owned chats, projects, Standalone practice, and Project grounding
 * gates. History lives in the learning store; the gui streams turns and
 * projects list/detail.
 */

/** UI callbacks for one streamed turn. */
interface ChatHandlers {
  /** Called with each assistant text delta as it arrives. */
  onDelta: (text: string) => void
  /** Non-terminal: a practice problem was proposed for this turn. */
  onPractice?: (problem: { id: string; statement: string }) => void
  /** Non-terminal: a pending hint offer (text gated until accept). */
  onHintOffered?: (offer: { problemId: string; id: string }) => void
  /** Non-terminal: solution was marked seen for a problem. */
  onSolutionSeen?: (payload: { problemId: string }) => void
  /**
   * Terminal gate: Project source excerpts or reused attempts need
   * confirmation before a provider call. No reply text was produced.
   */
  onConfirmationRequired?: (payload: ChatConfirmationRequiredPayload) => void
  /**
   * Terminal gate: selected account cannot receive excerpts; lists eligible
   * connected accounts for the learner (no silent switch).
   */
  onGroundingUnavailable?: (payload: ChatGroundingUnavailablePayload) => void
  /** Terminal: the turn completed with the full reply text, selection
   *  attribution, and optional grounding label/citations. */
  onDone: (text: string, attribution: ActiveModelSelection, grounding?: ChatDoneGrounding) => void
  /** Terminal: the turn failed (HTTP error, stream error, or abort). */
  onError: (message: string) => void
}

/** A handle on the in-flight turn. */
interface ChatStreamHandle {
  /** Aborts the turn; the pending handlers' onError runs with the abort message. */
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

// Dispatches one chat SSE frame to the turn's handlers; true once a
// terminal event (done/error/grounding gate) was handled. Frames that fail
// contract validation reject the stream at the parse, like malformed JSON
// did before the typed client.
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

/**
 * Starts one chat turn: POSTs a ChatRequest to the sidecar and streams
 * the reply through the handlers. Failures arrive via `onError`; the
 * returned handle only aborts.
 *
 * @param {ChatRequest} body - text turn, practice request, or feedback request.
 * @param {ChatHandlers} handlers - terminal and delta callbacks.
 * @returns {ChatStreamHandle} the abort handle.
 */
function streamChat(body: ChatRequest, handlers: ChatHandlers): ChatStreamHandle {
  const controller = new AbortController()
  void runChatSafely(body, handlers, controller.signal)
  return { abort: () => controller.abort() }
}

/** Lists Standalone and project chats from the sidecar learning store. */
async function listChats(): Promise<ChatSummary[]> {
  const body = await readJson(agentClient.chats.$get())
  return body.chats
}

/**
 * Creates an empty chat. Omit `projectId` for Standalone; pass a project
 * id to nest the chat under that project.
 */
async function createChat(projectId?: string): Promise<ChatSummary> {
  if (projectId === undefined) {
    return readJson(agentClient.chats.$post())
  }
  const response = await agentClient.projects[':projectId'].chats.$post({ param: { projectId } })
  if (response.status !== 201) throw await sidecarError(response)
  return response.json()
}

/** Loads one chat's summary and ordered messages, or throws on 404. */
async function getChat(chatId: string): Promise<ChatDetail> {
  const response = await agentClient.chats[':chatId'].$get({ param: { chatId } })
  if (response.status !== 200) {
    throw await sidecarError(response)
  }
  return response.json()
}

/** Deletes a chat and its messages; throws on 404. */
async function deleteChat(chatId: string): Promise<void> {
  await ensureOk(agentClient.chats[':chatId'].$delete({ param: { chatId } }))
}

/** Lists Projects from the learning store. */
async function listProjects(): Promise<Project[]> {
  const body = await readJson(agentClient.projects.$get())
  return body.projects
}

/** Asks the sidecar to draft a Project plan from a goal (nothing persisted). */
async function draftProject(input: ProjectDraftRequest): Promise<ProjectPlan> {
  const response = await agentClient.projects.draft.$post({ json: input })
  if (!response.ok) throw await sidecarError(response)
  return ProjectPlan.assert(await response.json())
}

/** Persists a reviewed Project plan as a new Project; optional include moves a Standalone chat. */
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

/** Updates an existing Project's plan (goal history retained server-side). */
async function updateProject(projectId: string, plan: ProjectPlan): Promise<Project> {
  const response = await agentClient.projects[':projectId'].$patch({
    param: { projectId },
    json: plan,
  })
  if (!response.ok) throw await sidecarError(response)
  return Project.assert(await response.json())
}

/** Deletes a Project and its nested chats. */
async function deleteProject(projectId: string): Promise<void> {
  await ensureOk(agentClient.projects[':projectId'].$delete({ param: { projectId } }))
}

/**
 * Records confirmation for one Project and provider account.
 * Omit `dataKind` for source excerpts, the default.
 */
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

/** Loads the latest practice problem for a chat (any status), or null. */
async function getPractice(chatId: string): Promise<PracticeProblem | null> {
  const response = await agentClient.chats[':chatId'].practice.$get({ param: { chatId } })
  if (response.status !== 200) throw await sidecarError(response)
  return (await response.json()).problem
}

/** Applies a Focus action (leave/resume/reveal/submit/help/skip) to one problem. */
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
  deleteChat,
  deleteProject,
  draftProject,
  getChat,
  getPractice,
  listChats,
  listProjects,
  streamChat,
  updateProject,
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
