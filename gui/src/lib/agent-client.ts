import type { AgentApp } from '@moko/agent'
import { ErrorResponse } from '@moko/agent-contract'
import { hc } from 'hono/client'
import type { ClientResponse } from 'hono/client'

import { agentUrl } from './agent-auth/state'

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

async function sidecarError(response: SidecarResponse<unknown>): Promise<Error> {
  const body = await response.json().catch(() => undefined)
  try {
    return new Error(ErrorResponse.assert(body).error)
  } catch {
    return new Error(`sidecar request failed: ${response.status}`)
  }
}

async function readJson<T>(request: Promise<SidecarResponse<T>>): Promise<T> {
  const response = await request
  if (!response.ok) {
    throw await sidecarError(response)
  }
  return response.json()
}

async function ensureOk<T>(request: Promise<ClientResponse<T>>): Promise<ClientResponse<T>> {
  const response = await request
  if (!response.ok) {
    throw await sidecarError(response)
  }
  return response
}

export { agentClient, ensureOk, readJson, sidecarError }
