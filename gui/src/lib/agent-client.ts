import type { AgentApp } from '@moko/agent'
import { ErrorResponse } from '@moko/agent-contract'
import { hc } from 'hono/client'
import type { ClientResponse } from 'hono/client'

import { loopbackAgentUrl, resolveAgentConnection } from './agent-auth/state'

async function agentFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const { url, token } = await resolveAgentConnection()
  const requested = new URL(String(input))
  const headers = new Headers(init?.headers)
  if (token !== null) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  return fetch(`${url}${requested.pathname}${requested.search}`, { ...init, headers })
}

const agentClient = hc<AgentApp>(loopbackAgentUrl, { fetch: agentFetch })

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

async function readChecked<T>(
  request: Promise<SidecarResponse<unknown>>,
  schema: { assert: (data: unknown) => T },
): Promise<T> {
  return schema.assert(await readJson(request))
}

async function ensureOk<T>(request: Promise<ClientResponse<T>>): Promise<ClientResponse<T>> {
  const response = await request
  if (!response.ok) {
    throw await sidecarError(response)
  }
  return response
}

export { agentClient, ensureOk, readChecked, readJson, sidecarError }
