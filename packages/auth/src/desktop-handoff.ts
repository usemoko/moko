import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint, getSessionFromCtx } from 'better-auth/api'
import { z } from 'zod'

/** Handoff codes live for ~60 seconds — just long enough for the app to catch the deep link. */
const HANDOFF_CODE_TTL_MS = 60_000

interface DesktopHandoffOptions {
  /** The desktop deep-link URL the handoff endpoint redirects to (e.g. `moko://auth/callback`). */
  deepLinkCallback: string
}

interface HandoffCodeRow {
  challenge: string
  sessionToken: string
  expiresAt: Date
}

/** Base64url-encode raw digest bytes (no padding).
 * @param {ArrayBuffer} buffer - the digest bytes.
 * @returns {string} base64url-encoded string.
 */
function base64url(buffer: ArrayBuffer): string {
  let binary = ''
  for (const byte of new Uint8Array(buffer)) {
    binary += String.fromCodePoint(byte)
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
}

/**
 * RFC 7636 S256 challenge: base64url(SHA-256(verifier)), matching the app's
 * WebCrypto computation.
 *
 * @param {string} verifier - the PKCE verifier.
 * @returns {Promise<string>} the base64url-encoded challenge.
 */
async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(digest)
}

/**
 * `GET /api/auth/desktop-handoff` (spec auth flow step 4). Runs after the
 * GitHub OAuth callback with the session cookie present: mints a
 * cryptographically random single-use code bound to the app's PKCE challenge
 * (carried in the `challenge` query param, which rides through the OAuth
 * state inside callbackURL) and redirects the browser to
 * `moko://auth/callback?code=…`. The code — never the session token —
 * transits the OS URL handler.
 *
 * @param {string} deepLinkCallback - the desktop deep-link callback URL.
 * @returns {import('better-auth/api').AuthEndpoint} the handoff endpoint.
 */
function handoffEndpoint(deepLinkCallback: string) {
  return createAuthEndpoint('/desktop-handoff', { method: 'GET' }, async (ctx) => {
    const session = await getSessionFromCtx(ctx)
    if (!session?.user) {
      throw new APIError('UNAUTHORIZED')
    }
    const challenge = ctx.query?.challenge
    if (typeof challenge !== 'string' || challenge.length === 0) {
      throw new APIError('BAD_REQUEST', { message: 'missing challenge' })
    }
    const code = crypto.randomUUID()
    await ctx.context.adapter.create({
      model: 'handoffCode',
      data: {
        code,
        challenge,
        sessionToken: session.session.token,
        expiresAt: new Date(Date.now() + HANDOFF_CODE_TTL_MS),
      },
    })
    return ctx.redirect(`${deepLinkCallback}?code=${encodeURIComponent(code)}`)
  })
}

/**
 * `POST /api/auth/desktop-exchange` (spec auth flow step 5). Consumes the
 * code exactly once (atomic adapter `consumeOne`) and returns the raw session
 * token only when the PKCE verifier hashes to the stored challenge and the
 * code has not expired. The raw token is fine: the bearer plugin signs
 * unsigned tokens.
 *
 * @returns {import('better-auth/api').AuthEndpoint} the exchange endpoint.
 */
function exchangeEndpoint() {
  return createAuthEndpoint(
    '/desktop-exchange',
    {
      method: 'POST',
      body: z.object({ code: z.string(), verifier: z.string() }),
    },
    async (ctx) => {
      const { code, verifier } = ctx.body
      const row = await ctx.context.adapter.consumeOne<HandoffCodeRow>({
        model: 'handoffCode',
        where: [{ field: 'code', value: code }],
      })
      if (!row) {
        throw new APIError('BAD_REQUEST', { message: 'invalid code' })
      }
      const expired = row.expiresAt.getTime() <= Date.now()
      if (expired || row.challenge !== (await pkceChallenge(verifier))) {
        throw new APIError('BAD_REQUEST', { message: 'invalid code' })
      }
      return ctx.json({ token: row.sessionToken })
    },
  )
}

/**
 * Desktop sign-in handoff plugin (spec auth flow steps 3-5).
 *
 * @param {DesktopHandoffOptions} options - the deep-link callback URL.
 * @returns {BetterAuthPlugin} the plugin registering both endpoints.
 */
function desktopHandoff({ deepLinkCallback }: DesktopHandoffOptions) {
  return {
    id: 'desktop-handoff',
    schema: {
      handoffCode: {
        modelName: 'handoffCode',
        // drizzle-kit owns migrations for this table (see @moko/db).
        disableMigration: true,
        fields: {
          code: { type: 'string', required: true, unique: true },
          challenge: { type: 'string', required: true },
          sessionToken: { type: 'string', required: true },
          expiresAt: { type: 'date', required: true },
        },
      },
    },
    endpoints: {
      desktopHandoff: handoffEndpoint(deepLinkCallback),
      desktopExchange: exchangeEndpoint(),
    },
  } satisfies BetterAuthPlugin
}

export { desktopHandoff }
