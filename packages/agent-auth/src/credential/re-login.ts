/**
 * Re-login (definitive OAuth refresh failure) persistence helpers.
 *
 * Soft-disabled credential rows carry a fixed, secret-free
 * {@link RELOGIN_DISABLED_CAUSE}. Only that stable marker encodes an
 * unresolved re-login prompt. Legacy free-form causes such as
 * `oauth refresh failed: …` are ignored: they may remain on rows that
 * were already resolved by a prior-version re-login or logout, and must
 * not resurface as prompts after upgrade. Listing projects only public
 * identity fields (provider / email / orgName) — never access or refresh
 * tokens.
 */

import { isPlainRecord, parseJson } from './serde.js'
import type { AuthRow } from './serde.js'

/** Fixed soft-disable cause for a definitive OAuth refresh failure. */
const RELOGIN_DISABLED_CAUSE = 'oauth_refresh_failed'

/**
 * One account that needs an interactive re-login: public identity only.
 */
interface ReLoginAccount {
  provider: string
  email?: string
  orgName?: string
  cause: string
}

/**
 * Whether a soft-disable cause marks a definitive refresh failure that
 * should surface as a re-login prompt. Only the fixed
 * {@link RELOGIN_DISABLED_CAUSE} counts; legacy textual
 * `oauth refresh failed:…` prefixes and logout/replaced/generic disables
 * do not.
 *
 * @param {string | null | undefined} cause - the row's disabled_cause.
 * @returns {boolean} true when the cause is the durable re-login marker.
 */
function isReLoginDisabledCause(cause: string | null | undefined): boolean {
  if (cause === null || cause === undefined) {
    return false
  }
  return cause.trim() === RELOGIN_DISABLED_CAUSE
}

/**
 * Public OAuth identity fields from a row payload. Tokens and other secret
 * fields in `data` are ignored.
 *
 * @param {string} data - the raw JSON credential payload.
 * @returns {{ email?: string; orgName?: string }} public identity fields.
 */
function publicOAuthIdentity(data: string): { email?: string; orgName?: string } {
  const parsed = parseJson(data)
  if (!isPlainRecord(parsed)) {
    return {}
  }
  const email =
    typeof parsed.email === 'string' && parsed.email.trim().length > 0
      ? parsed.email.trim().toLowerCase()
      : undefined
  const orgName =
    typeof parsed.orgName === 'string' && parsed.orgName.trim().length > 0
      ? parsed.orgName.trim()
      : undefined
  return {
    ...(email !== undefined ? { email } : {}),
    ...(orgName !== undefined ? { orgName } : {}),
  }
}

/**
 * Projects a disabled credential row as a re-login account when its cause
 * is the durable definitive-failure marker; `undefined` otherwise (or when
 * the row is still active).
 *
 * @param {AuthRow} row - the raw credential row.
 * @returns {ReLoginAccount | undefined} the public re-login entry, if any.
 */
function toReLoginAccount(row: AuthRow): ReLoginAccount | undefined {
  if (!isReLoginDisabledCause(row.disabled_cause)) {
    return undefined
  }
  const identity = row.credential_type === 'oauth' ? publicOAuthIdentity(row.data) : {}
  return {
    provider: row.provider,
    ...identity,
    cause: RELOGIN_DISABLED_CAUSE,
  }
}

export { isReLoginDisabledCause, publicOAuthIdentity, RELOGIN_DISABLED_CAUSE, toReLoginAccount }
export type { ReLoginAccount }
