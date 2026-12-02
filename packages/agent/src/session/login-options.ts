import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { LoginOptions as PiLoginOptions } from '@earendil-works/pi-ai'
import { credentialStorePath } from '@moko/agent-auth'

const OPENAI = 'openai'

const MOKO_AGENT_NAME = 'Moko'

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

function loginOptionsFor(provider: string): PiLoginOptions | undefined {
  if (provider !== OPENAI) {
    return undefined
  }
  return { getDeviceId: getOrCreateChatGptHostId, agentName: MOKO_AGENT_NAME }
}

export { chatGptHostIdPath, getOrCreateChatGptHostId, loginOptionsFor }
