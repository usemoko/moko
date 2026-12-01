import { ChatConfirmationRequiredPayload } from '@moko/agent-contract'
import {
  FocusAttemptInspectResponse,
  FocusResponse,
  ProjectFocusResponse,
} from '@moko/agent-contract/focus'
import type {
  FocusActivity,
  FocusAttemptInspect,
  FocusNextStep,
  FocusRecap as FocusRecapData,
  ProjectFocusRecap as ProjectFocusRecapData,
  ProjectFocusRole,
  ProjectFocusWork,
} from '@moko/agent-contract/focus'

import { agentClient, sidecarError } from '../lib/agent-client'
import { readSse } from '../lib/sse'

/**
 * Focus recap fetch + label helpers (#90, #91).
 */

/**
 * @returns typed Focus route client
 */
function focusRoutes() {
  return agentClient.chats[':chatId'].focus
}

function activityKindLabel(kind: FocusActivity['kind']): string {
  switch (kind) {
    case 'empty': {
      return 'No activity yet'
    }
    case 'explanation': {
      return 'Explanation'
    }
    case 'unfinished-problem': {
      return 'Unfinished problem'
    }
    case 'skip': {
      return 'Skipped practice'
    }
    case 'reveal': {
      return 'Solution revealed'
    }
    case 'attempt': {
      return 'Attempt'
    }
    default: {
      const exhaustive: never = kind
      return exhaustive
    }
  }
}

function nextStepKindLabel(kind: FocusNextStep['kind']): string {
  switch (kind) {
    case 'explicit-request': {
      return 'You asked'
    }
    case 'sticking-point': {
      return 'Sticking point'
    }
    case 'resume': {
      return 'Resume'
    }
    case 'fresh-problem': {
      return 'Fresh problem'
    }
    case 'continue': {
      return 'Continue'
    }
    default: {
      const exhaustive: never = kind
      return exhaustive
    }
  }
}

function formatWhen(epochMs: number): string {
  return new Date(epochMs).toLocaleString()
}

/**
 * @param {string} chatId - Standalone chat id
 * @returns {Promise<FocusRecapData>} validated Focus recap payload
 */
async function loadFocus(chatId: string): Promise<FocusRecapData> {
  const response = await focusRoutes().$get({ param: { chatId } })
  if (response.status !== 200) {
    throw await sidecarError(response)
  }
  return FocusResponse.assert(await response.json()).focus
}

/**
 * Shared attempt projection for inspect-in-place (#91).
 *
 * @param {string} chatId - Standalone chat id
 * @param {string} attemptId - attempt id
 * @returns {Promise<FocusAttemptInspect>} inspect payload
 */
async function loadFocusAttempt(chatId: string, attemptId: string): Promise<FocusAttemptInspect> {
  const response = await focusRoutes().attempts[':attemptId'].$get({
    param: { chatId, attemptId },
  })
  if (response.status !== 200) {
    throw await sidecarError(response)
  }
  return FocusAttemptInspectResponse.assert(await response.json()).attempt
}

function errorMessageFromSsePayload(data: string, fallback: string): string {
  try {
    const payload: unknown = JSON.parse(data)
    if (
      payload &&
      typeof payload === 'object' &&
      'message' in payload &&
      typeof payload.message === 'string' &&
      payload.message.trim().length > 0
    ) {
      const { message } = payload
      return message
    }
  } catch {
    // keep safe default
  }
  return fallback
}

type ReuseConfirmation = Extract<ChatConfirmationRequiredPayload, { dataKind: 'reused-attempts' }>

async function awaitRefreshBody(
  body: ReadableStream<Uint8Array>,
): Promise<ReuseConfirmation | undefined> {
  for await (const event of readSse(body)) {
    if (event.event === 'done') {
      return
    }
    if (event.event === 'error') {
      throw new Error(errorMessageFromSsePayload(event.data, 'Focus refresh failed'))
    }
    if (event.event === 'confirmation-required') {
      const payload = ChatConfirmationRequiredPayload.assert(JSON.parse(event.data))
      if (payload.dataKind === 'reused-attempts') {
        return payload
      }
      throw new Error('Unexpected source confirmation on Focus refresh')
    }
  }
  throw new Error('Focus refresh ended without a terminal event')
}

/**
 * POST refresh and wait for a terminal SSE done/error frame.
 *
 * @param {string} chatId - Standalone chat id
 * @returns {Promise<void>} resolves when SSE reports done
 */
async function runFocusRefresh(chatId: string): Promise<void> {
  const response = await focusRoutes().refresh.$post({ param: { chatId } })
  if (!response.ok) {
    throw new Error('Focus refresh failed')
  }
  const { body } = response
  if (!body) {
    throw new Error('Focus refresh ended without a body')
  }
  await awaitRefreshBody(body)
}

function projectFocusRoutes() {
  return agentClient.projects[':projectId'].focus
}

/**
 * @param {string} projectId - project id
 * @returns {Promise<ProjectFocusRecapData>} validated Project Focus recap
 */
async function loadProjectFocus(projectId: string): Promise<ProjectFocusRecapData> {
  const response = await projectFocusRoutes().$get({ param: { projectId } })
  if (!response.ok) throw await sidecarError(response)
  return ProjectFocusResponse.assert(await response.json()).focus
}

/**
 * POST Project Focus refresh; return a terminal reuse gate without treating it as a failed refresh.
 */
async function runProjectFocusRefresh(projectId: string): Promise<ReuseConfirmation | undefined> {
  const response = await projectFocusRoutes().refresh.$post({ param: { projectId } })
  if (!response.ok) throw await sidecarError(response)
  if (response.body === null) {
    throw new Error('Focus refresh returned an empty body')
  }
  return awaitRefreshBody(response.body)
}

function projectRoleLabel(role: ProjectFocusRole): string {
  switch (role) {
    case 'progress':
      return 'Progress'
    case 'groundwork':
      return 'Groundwork'
    case 'uncertainty':
      return 'Uncertainty'
    default: {
      const exhaustive: never = role
      return exhaustive
    }
  }
}

function projectWorkLabel(work: ProjectFocusWork): string {
  switch (work) {
    case 'independent':
      return 'Independent'
    case 'assisted':
      return 'Assisted'
    default: {
      const exhaustive: never = work
      return exhaustive
    }
  }
}

export {
  activityKindLabel,
  formatWhen,
  loadFocus,
  loadFocusAttempt,
  loadProjectFocus,
  nextStepKindLabel,
  projectRoleLabel,
  projectWorkLabel,
  runFocusRefresh,
  runProjectFocusRefresh,
}
