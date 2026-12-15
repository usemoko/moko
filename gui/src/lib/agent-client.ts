import type { AgentApp } from '@moko/agent'
import { ErrorResponse } from '@moko/agent-contract'
import { hc } from 'hono/client'
import type { ClientResponse } from 'hono/client'

import { loopbackAgentUrl, resolveAgentConnection } from './agent-auth/state'
import type { AgentConnection } from './agent-auth/state'

let cachedConnection: Promise<AgentConnection> | undefined

function agentConnection(): Promise<AgentConnection> {
  if (cachedConnection === undefined) {
    const pending = resolveAgentConnection()
    cachedConnection = pending
    pending.catch(() => {
      if (cachedConnection === pending) cachedConnection = undefined
    })
  }
  return cachedConnection
}

function sendToAgent(
  { url, token }: AgentConnection,
  requested: URL,
  init: RequestInit | undefined,
): Promise<Response> {
  const headers = new Headers(init?.headers)
  if (token !== null) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  return fetch(`${url}${requested.pathname}${requested.search}`, { ...init, headers })
}

async function agentFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const requested = new URL(String(input))
  const used = agentConnection()
  const connection = await used
  try {
    return await sendToAgent(connection, requested, init)
  } catch (error) {
    if (!(error instanceof TypeError) || init?.signal?.aborted === true) throw error
    if (cachedConnection === used) cachedConnection = undefined
    return sendToAgent(await agentConnection(), requested, init)
  }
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
