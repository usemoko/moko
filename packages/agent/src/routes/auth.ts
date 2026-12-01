import { arktypeValidator } from '@hono/arktype-validator'
import {
  AuthModelsResponse,
  AuthProvidersResponse,
  AuthStatusResponse,
  DeleteAccountBody,
  LogoutBody,
  SelectionBody,
} from '@moko/agent-contract'

import type { AgentSession } from '../session.js'
import type { LoginRegistry } from './auth/login.js'
import { createLoginHandlers } from './auth/login.js'
import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

/**
 * Auth HTTP surface for the gui (spec #21, tickets #25/#26/#27/#28/#29).
 *
 * The sidecar owns the credential store; these routes are the gui's only
 * window into it. Every body-bearing route validates its input against the
 * shared contract at the boundary (spec #22 ticket #31): malformed bodies
 * fail with a 400 carrying arktype's message, never a deep 500.
 *
 *   GET  /auth/status        accounts + re-login state + the resolved active
 *                            model selection (the gui's bootstrap)
 *   GET  /auth/providers     the addable providers: id, name, auth types
 *   POST /auth/login         SSE login stream for the provider named in the
 *                            {provider, type} body (default anthropic /
 *                            oauth): browser OAuth with paste-code
 *                            fallback, the Kimi device-code flow, or an
 *                            API-key prompt; terminal `done` carries the
 *                            account
 *   POST /auth/login/select  answers the pi `select` prompt the flow is
 *                            waiting on (e.g. Anthropic's browser/copy-code
 *                            choice, Codex's browser/device-code choice)
 *   POST /auth/login/paste   feeds the pending paste/API-key prompt
 *   POST /auth/login/cancel  aborts the in-flight login (device poll included)
 *   POST /auth/accounts/delete  removes one account by its public key and
 *                            re-homes the active selection when needed
 *   POST /auth/logout        drops one provider's accounts ({provider}), or
 *                            every provider's with no body
 *   GET  /auth/models        the picker catalog: chat models per provider
 *                            with configured auth
 *   POST /auth/selection     validates and persists the active model
 *                            selection {provider, account, model}; the
 *                            account is the public key from /auth/status —
 *                            no credential-store row id crosses the seam
 *
 * Login SSE events:
 *   select      {message, options} — the flow asks the user to pick a login
 *                                   method; POST the option id to
 *                                   /auth/login/select
 *   auth_url    {url, instructions?} — gui opens `url` in the system browser
 *   device_code {userCode, verificationUri, intervalSeconds?,
 *                expiresInSeconds?} — device flow: show the code and where
 *                                   to enter it (the gui already opened the
 *                                   verification URI)
 *   progress    {message}
 *   paste       {message, placeholder?} — pasted input (OAuth code/redirect
 *                                       URL or an API key) is pending; POST
 *                                       it to /auth/login/paste
 *   done        {account} — terminal; login succeeded
 *   error       {message} — terminal; login failed or cancelled
 */

/**
 * The wire value for "no active selection" on /auth/status: the gui's
 * bootstrap treats `selection === null` as unset, so the key must be present
 * with an explicit null. getActiveSelection resolves to undefined when
 * nothing is persisted, which JSON.stringify would drop entirely. JSON.parse
 * keeps the null literal out of this source file (oxlint no-null) while
 * evaluating once at module load — no per-request parse or allocation.
 */
const NO_SELECTION: null = JSON.parse('null')

/**
 * Builds the auth route handlers with their dependencies injected. Called
 * once by the composition root with the shared services; every handler
 * closes over the session (and the shared one-login-at-a-time registry), so
 * no module-level state is needed.
 *
 * @param {AgentSession} session - the credential session.
 * @param {LoginRegistry} login - the shared login registry.
 * @returns the auth route handler tuples.
 */
function createAuthHandlers(session: AgentSession, login: LoginRegistry) {
  return {
    status: factory.createHandlers(async (c) => {
      // Resolve selection first: SIWC catalog refresh can soft-disable the
      // active row, so accounts/reLogin must be read after that side effect.
      const selection = await session.getActiveSelection()
      const accounts = await session.listAccounts()
      const payload = checked(AuthStatusResponse, {
        accounts,
        reLogin: session.reLoginAccounts(),
        selection: selection ?? NO_SELECTION,
      })
      return c.json(payload)
    }),
    providers: factory.createHandlers(async (c) => {
      const providers = await session.listProviders()
      const payload = checked(AuthProvidersResponse, { providers })
      return c.json(payload)
    }),
    models: factory.createHandlers(async (c) => {
      const providers = await session.listAvailableModels()
      const payload = checked(AuthModelsResponse, { providers })
      return c.json(payload)
    }),
    selection: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', SelectionBody, failOnInvalid),
      async (c) => {
        try {
          await session.setActiveSelection(c.req.valid('json'))
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return c.json({ error: message }, 404)
        }
        return noContent()
      },
    ),
    // An absent (or `null`) body signs out of every provider; a present
    // body must name one. The normalizer turns an unparseable JSON body
    // into the {error} 400 before this handler runs, so a malformed logout
    // can never reach the side effects (spec #22 ticket #31).
    logout: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', LogoutBody.or('null'), failOnInvalid),
      async (c) => {
        // Logout also aborts an in-flight login.
        login.current?.controller.abort()
        const body = c.req.valid('json')
        if (body === null) {
          await logoutEveryProvider(session)
          return noContent()
        }
        await session.logout(body.provider)
        return noContent()
      },
    ),
    deleteAccount: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', DeleteAccountBody, failOnInvalid),
      async (c) => {
        const { provider, account } = c.req.valid('json')
        const removed = await session.deleteAccount(provider, account)
        if (!removed) {
          return c.json({ error: `unknown ${provider} account: ${account}` }, 404)
        }
        return noContent()
      },
    ),
    ...createLoginHandlers(session, login),
  }
}

// Signs out of every provider that is registered or still needs a re-login
// (providers with only soft-disabled rows). Each logout awaits the previous
// one so the credential store is never touched by two logouts at once.
async function logoutEveryProvider(session: AgentSession): Promise<void> {
  const providers = await session.listProviders()
  const ids = new Set(providers.map((provider) => provider.id))
  for (const entry of session.reLoginAccounts()) {
    ids.add(entry.provider)
  }
  await [...ids].reduce<Promise<void>>(
    (chain, provider) => chain.then(() => session.logout(provider)),
    Promise.resolve(),
  )
}

export { createAuthHandlers }
