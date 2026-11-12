import { agentUrl } from './claude-auth-state'

/**
 * Sidecar HTTP API: thin fetch wrapper that surfaces the sidecar's `error`
 * JSON bodies as thrown Errors.
 */

/**
 * Requests a sidecar route and throws a useful Error on non-2xx responses.
 *
 * @param {string} path - the route path (e.g. `/auth/status`).
 * @param {RequestInit} [init] - fetch options.
 * @returns {Promise<Response>} the ok response.
 */
async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${agentUrl}${path}`, init)
  if (response.ok) {
    return response
  }
  const body = (await response.json().catch(() => ({}))) as { error?: string } | undefined
  throw new Error(body?.error ?? `sidecar request failed: ${response.status}`)
}

export { request }
