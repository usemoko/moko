/**
 * pi-ai login options for the Sign in with ChatGPT flow (issue #79).
 *
 * pi-ai 1.5.2's `openai` provider OAuth (`loginOpenAIChatGPT`) dynamically
 * registers each sign-in as an agent client and identifies the installation
 * ("agent host") by a stable URI derived from `getDeviceId()` —
 * `urn:uuid:<uuid>` — plus an `agent_name_hint`. The device id must be a
 * UUID and must stay stable across sessions and restarts, so moko persists
 * one per installation in a plaintext file next to the credential store
 * database (the same directory `MOKO_CREDENTIAL_STORE_PATH` pins in tests
 * and local mode), written owner-only like the Kimi device id.
 *
 * Unlike the Kimi fingerprint headers (best-effort by contract), the host
 * id is a registration identity: an unwritable file must fail the login
 * visibly rather than silently register a throwaway installation, so
 * filesystem errors here propagate into the login error stream.
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { LoginOptions as PiLoginOptions } from '@earendil-works/pi-ai'
import { credentialStorePath } from '@moko/agent-auth'

/** pi-ai's provider id whose OAuth flow is Sign in with ChatGPT. */
const OPENAI = 'openai'

/** The agent name moko introduces itself with during ChatGPT sign-in. */
const MOKO_AGENT_NAME = 'Moko'

/** File holding the per-installation ChatGPT agent host id, next to the credential DB. */
const CHATGPT_HOST_ID_FILENAME = 'chatgpt-host-id'

/** pi's own validation pattern; a file that does not match is regenerated. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu

/**
 * The host-id file path: beside the credential store database, so the env
 * override that isolates test stores isolates host ids too.
 *
 * @returns {string} the absolute file path.
 */
function chatGptHostIdPath(): string {
  return join(dirname(credentialStorePath()), CHATGPT_HOST_ID_FILENAME)
}

/**
 * The persisted per-installation host id: the existing file's UUID when
 * present and valid, else a freshly generated UUID persisted owner-only
 * (0o600). Called lazily by pi-ai only when a login flow needs it, so the
 * id is chosen at the first Sign in with ChatGPT sign-in and returned
 * unchanged on every later call, session, and restart.
 *
 * @returns {string} the stable installation UUID.
 */
function getOrCreateChatGptHostId(): string {
  const path = chatGptHostIdPath()
  try {
    const existing = readFileSync(path, 'utf8').trim()
    if (UUID_PATTERN.test(existing)) {
      return existing.toLowerCase()
    }
  } catch {
    // Missing or unreadable file: (re)create below. A corrupt file must
    // not wedge every future login on pi's UUID validation.
  }
  const hostId = randomUUID()
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${hostId}\n`, { mode: 0o600 })
  return hostId
}

/**
 * The pi-ai login options for one provider: Sign in with ChatGPT gets the
 * persisted host id and moko's agent name; every other provider keeps its
 * existing behavior (no options).
 *
 * @param {string} provider - the pi-ai provider id.
 * @returns {PiLoginOptions | undefined} the options to pass to `Models.login`.
 */
function loginOptionsFor(provider: string): PiLoginOptions | undefined {
  if (provider !== OPENAI) {
    return undefined
  }
  return { getDeviceId: getOrCreateChatGptHostId, agentName: MOKO_AGENT_NAME }
}

export { chatGptHostIdPath, getOrCreateChatGptHostId, loginOptionsFor }
