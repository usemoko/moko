import { createModels, InMemoryCredentialStore } from '@earendil-works/pi-ai'
import type {
  AuthOperationOptions,
  AuthPrompt,
  Credential,
  CredentialInfo,
  CredentialStore,
  Models,
} from '@earendil-works/pi-ai'
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'

/**
 * Claude credential session layer for the sidecar.
 *
 * Custody contract (spec #14 "Credential custody"):
 * - The Claude OAuth credential lives in memory only, inside pi's
 *   {@link InMemoryCredentialStore}. pi's library has no file-writing code
 *   path, so no `auth.json` can ever be produced; we additionally never
 *   pass a file-backed store.
 * - Every write to the "anthropic" provider flows through
 *   {@link NotifyingCredentialStore.modify} — both the login credential and
 *   every refresh-token rotation. The write hook forwards each stored
 *   credential to the gui (over `GET /auth/rotations`) so the keychain entry
 *   under `claude-oauth` stays current. This hook is the ONLY observation
 *   point pi offers for rotations (there is no rotation event).
 * - On startup the gui injects the keychain-read credential via
 *   {@link AgentSession.injectCredential}; logout drops it from memory and
 *   the gui deletes the keychain entry.
 */

const ANTHROPIC = 'anthropic'

/**
 * Called for every anthropic credential write: the stored credential after a
 * login, rotation, or injection, or omitted after a delete (logout).
 */
type CredentialWriteListener = (credential?: Credential) => void

/**
 * In-memory store that notifies on every anthropic write. Delegates storage
 * to pi's stock {@link InMemoryCredentialStore} so locking semantics match
 * the library exactly.
 */
class NotifyingCredentialStore implements CredentialStore {
  private readonly inner = new InMemoryCredentialStore()
  private readonly onWrite: CredentialWriteListener

  constructor(onWrite: CredentialWriteListener) {
    this.onWrite = onWrite
  }

  read(providerId: string, options?: AuthOperationOptions): Promise<Credential | undefined> {
    return this.inner.read(providerId, options)
  }

  list(options?: AuthOperationOptions): Promise<readonly CredentialInfo[]> {
    return this.inner.list(options)
  }

  async modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    options?: AuthOperationOptions,
  ): Promise<Credential | undefined> {
    // `modify` is pi's only write path: login, rotation, and injection all
    // land here. Notify with the post-write stored credential so listeners
    // (gui keychain mirror) see exactly what is held in memory.
    const stored = await this.inner.modify(providerId, fn, options)
    if (providerId === ANTHROPIC) {
      this.onWrite(stored)
    }
    return stored
  }

  delete(providerId: string, options?: AuthOperationOptions): Promise<void> {
    if (providerId === ANTHROPIC) {
      this.onWrite()
    }
    return this.inner.delete(providerId, options)
  }
}

interface AgentSession {
  /** pi Models collection backed by the notifying in-memory store. */
  readonly models: Models
  /** True when an OAuth credential is held in memory. */
  hasCredential: () => Promise<boolean>
  /** The credential currently held in memory, if any. */
  currentCredential: () => Promise<Credential | undefined>
  /** Store an injected credential (gui keychain read on startup). */
  injectCredential: (credential: Credential) => Promise<void>
  /** Drop the in-memory credential (gui also deletes the keychain entry). */
  logout: () => Promise<void>
  /**
   * Force a refresh-token rotation now, regardless of expiry, and persist the
   * rotated credential through the store (→ onWrite → keychain). This is the
   * mid-chat 401 recovery primitive: pi never retries 401s and never refreshes
   * reactively, so the caller catches the 401, calls this, and retries once.
   * Returns the rotated credential.
   */
  forceRefresh: () => Promise<Credential>
  /**
   * Run pi's stock Anthropic OAuth login. The caller supplies the
   * {@link AuthInteraction} bridge (SSE in the HTTP layer).
   */
  login: (interaction: {
    signal?: AbortSignal
    prompt: (prompt: AuthPrompt) => Promise<string>
    notify: (event: unknown) => void
  }) => Promise<Credential>
  /** Subscribe to anthropic credential writes (rotations and logout). */
  onCredentialWrite: (listener: CredentialWriteListener) => () => void
}

interface WriteFanout {
  notify: CredentialWriteListener
  subscribe: (listener: CredentialWriteListener) => () => void
}

function createWriteFanout(): WriteFanout {
  const listeners = new Set<CredentialWriteListener>()
  return {
    notify(credential) {
      for (const listener of listeners) {
        listener(credential)
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/**
 * Force a rotation regardless of expiry and read the rotated credential back.
 * minOAuthValidityMs: MAX_SAFE_INTEGER makes resolveStoredOAuth treat the
 * credential as always expiring, so it always rotates the refresh token and
 * persists the result via store.modify (→ write hook). pi 1.5.2 then re-checks
 * the *requested* minimum after the refresh and throws "expires too soon" —
 * unavoidable for MAX_SAFE_INTEGER, and the rotation has already been
 * persisted at that point, so swallow exactly that error.
 *
 * @param {Models} models - pi models collection driving the refresh.
 * @param {CredentialStore} store - the notifying in-memory store.
 * @returns {Promise<Credential>} the rotated OAuth credential.
 */
async function forceCredentialRefresh(models: Models, store: CredentialStore): Promise<Credential> {
  try {
    await models.getAuth(ANTHROPIC, { minOAuthValidityMs: Number.MAX_SAFE_INTEGER })
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('expires too soon')) {
      throw error
    }
  }
  const credential = await store.read(ANTHROPIC)
  if (!credential || credential.type !== 'oauth') {
    throw new Error('No Claude OAuth credential to refresh')
  }
  return credential
}

/**
 * Create the sidecar session: one in-memory Claude credential, rotation
 * forwarding, and pi's stock Anthropic OAuth login/refresh machinery.
 *
 * @param {object} [options] - optional listeners.
 * @param {(credential: Credential | undefined) => void} [options.onCredentialWrite] -
 *   called for every anthropic credential write (login, rotation, injection,
 *   delete). Rotations observed here MUST reach the gui so the keychain
 *   entry rotates too.
 * @returns {AgentSession} the session.
 */
function createSession(options?: { onCredentialWrite?: CredentialWriteListener }): AgentSession {
  const fanout = createWriteFanout()
  const store = new NotifyingCredentialStore((credential) => {
    options?.onCredentialWrite?.(credential)
    fanout.notify(credential)
  })
  const models = createModels({ credentials: store })
  models.setProvider(anthropicProvider())

  return {
    models,

    async hasCredential() {
      const check = await models.checkAuth(ANTHROPIC)
      return check?.type === 'oauth'
    },

    currentCredential() {
      return store.read(ANTHROPIC)
    },

    async injectCredential(credential) {
      // Documented injection pattern: modify is the only write path, so the
      // injection also flows through the write hook (the gui listener simply
      // re-writes the same value to the keychain; harmless idempotence).
      await store.modify(ANTHROPIC, () => Promise.resolve(credential))
    },

    async logout() {
      await models.logout(ANTHROPIC)
    },

    forceRefresh() {
      return forceCredentialRefresh(models, store)
    },

    login(interaction) {
      return models.login(ANTHROPIC, 'oauth', interaction)
    },

    onCredentialWrite: fanout.subscribe,
  }
}

export { createSession, type AgentSession, type CredentialWriteListener }
