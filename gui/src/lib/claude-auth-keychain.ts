import { invoke } from '@tauri-apps/api/core'

import { CLAUDE_KEYCHAIN_KEY, isClaudeCredential } from './claude-auth-state'
import type { ClaudeCredential } from './claude-auth-state'

/**
 * Keychain custody of the Claude credential (generalized shell keychain
 * commands, mirroring lib/auth.ts). The credential is stored JSON-stringified
 * under `claude-oauth`.
 */

/**
 * Reads and validates the credential from the OS keychain, if present.
 *
 * @returns {Promise<ClaudeCredential | undefined>} the stored credential, or
 *   undefined when absent or unparseable.
 */
async function readClaudeCredential(): Promise<ClaudeCredential | undefined> {
  const raw = await invoke<string | null>('keychain_get_token', { key: CLAUDE_KEYCHAIN_KEY })
  return raw ? parseKeychainJson(raw) : undefined
}

function parseKeychainJson(raw: string): ClaudeCredential | undefined {
  try {
    const parsed: unknown = JSON.parse(raw)
    return isClaudeCredential(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

async function writeClaudeCredential(credential: ClaudeCredential): Promise<void> {
  await invoke('keychain_set_token', {
    key: CLAUDE_KEYCHAIN_KEY,
    token: JSON.stringify(credential),
  })
}

async function deleteClaudeCredential(): Promise<void> {
  await invoke('keychain_delete_token', { key: CLAUDE_KEYCHAIN_KEY })
}

export { deleteClaudeCredential, readClaudeCredential, writeClaudeCredential }
