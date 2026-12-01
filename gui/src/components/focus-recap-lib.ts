import { FocusResponse } from '@moko/agent-contract/focus'
import type {
  FocusActivity,
  FocusNextStep,
  FocusRecap as FocusRecapData,
} from '@moko/agent-contract/focus'

import { agentClient, sidecarError } from '../lib/agent-client'
import { readSse } from '../lib/sse'

/**
 * Focus recap fetch + label helpers (#90).
 */

/**
 * @returns {(typeof agentClient.chats)[':chatId']['focus']} typed Focus route client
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

async function awaitRefreshBody(body: ReadableStream<Uint8Array>): Promise<void> {
  for await (const event of readSse(body)) {
    if (event.event === 'done') {
      return
    }
    if (event.event === 'error') {
      throw new Error(errorMessageFromSsePayload(event.data, 'Focus refresh failed'))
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

export { activityKindLabel, formatWhen, loadFocus, nextStepKindLabel, runFocusRefresh }
