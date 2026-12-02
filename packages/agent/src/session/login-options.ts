import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { LoginOptions as PiLoginOptions } from '@earendil-works/pi-ai'
import { credentialStorePath } from '@moko/agent-auth'

const OPENAI = 'openai'

const MOKO_AGENT_NAME = 'Moko'

const CHATGPT_HOST_ID_FILENAME = 'chatgpt-host-id'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu

function chatGptHostIdPath(): string {
  return join(dirname(credentialStorePath()), CHATGPT_HOST_ID_FILENAME)
}

function getOrCreateChatGptHostId(): string {
  const path = chatGptHostIdPath()
  try {
    const existing = readFileSync(path, 'utf8').trim()
    if (UUID_PATTERN.test(existing)) {
      return existing.toLowerCase()
    }
  } catch {}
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
