import type { AgentApp } from '@moko/agent'
import { ErrorResponse } from '@moko/agent-contract'
import { hc } from 'hono/client'
import type { ClientResponse } from 'hono/client'

import { agentUrl } from './agent-auth/state'

/**
 * Typed sidecar client (spec #22, ticket #31): the gui's single HTTP seam
 * to the agent sidecar. Route paths, request bodies and response payloads
 * are inferred from the sidecar's app type via hono's `hc` client, and SSE
 * frames are decoded against the shared contract — no hand-rolled fetch
 * wrappers, no ad-hoc wire shapes.
 */

const agentClient = hc<AgentApp>(agentUrl)

/**
 * The slice of a route response the helpers below rely on. Every `hc` route
 * call resolves to hono's `ClientResponse`, which satisfies this shape
 * structurally, so the helpers stay decoupled from hono's response generics
 * while `T` still infers as the route's concrete decoded payload — no cast,
 * no per-route schema, no hand-maintained client types.
 */
interface SidecarResponse<T> {
  readonly ok: boolean
  readonly status: number
  json(): Promise<T>
}

// The sidecar's error bodies carry `{error: string}`; anything else (empty
// body, different shape) falls back to a status-based message.
async function sidecarError(response: SidecarResponse<unknown>): Promise<Error> {
  const body = await response.json().catch(() => undefined)
  try {
    return new Error(ErrorResponse.assert(body).error)
  } catch {
    return new Error(`sidecar request failed: ${response.status}`)
  }
}

/**
 * Awaits a JSON route and returns its decoded payload; throws an Error
 * carrying the sidecar's `error` message on failure.
 *
 * @param {Promise<SidecarResponse<T>>} request - the in-flight client call.
 * @returns {Promise<T>} the decoded response payload.
 */
async function readJson<T>(request: Promise<SidecarResponse<T>>): Promise<T> {
  const response = await request
  if (!response.ok) {
    throw await sidecarError(response)
  }
  return response.json()
}

/**
 * Awaits a route and throws an Error carrying the sidecar's `error` message
 * on failure; returns the response (e.g. for SSE streams) on success.
 *
 * @param {Promise<ClientResponse<T>>} request - the in-flight client call.
 * @returns {Promise<ClientResponse<T>>} the ok response.
 */
async function ensureOk<T>(request: Promise<ClientResponse<T>>): Promise<ClientResponse<T>> {
  const response = await request
  if (!response.ok) {
    throw await sidecarError(response)
  }
  return response
}

export { agentClient, ensureOk, readJson, sidecarError }
