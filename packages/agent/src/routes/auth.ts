import type { AgentApp } from '../index.js'
import type { ActiveModelSelection, AgentSession } from '../session.js'
import type { LoginRegistry } from './auth/login.js'
import {
  registerCancelRoute,
  registerLoginRoute,
  registerPasteRoute,
  registerSelectAnswerRoute,
} from './auth/login.js'
import { NO_JSON_BODY, noContent, readJsonBody } from './auth/shared.js'

/**
 * Auth HTTP surface for the gui (spec #21, tickets #25/#26/#27/#28/#29).
 *
 * The sidecar owns the credential store; these routes are the gui's only
 * window into it:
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

function registerStatusRoute(app: AgentApp, session: AgentSession): void {
  app.get('/auth/status', async (c) => {
    const accounts = await session.listAccounts()
    const selection = await session.getActiveSelection()
    return c.json({
      accounts,
      reLogin: session.reLoginAccounts(),
      selection: selection ?? NO_SELECTION,
    })
  })
}

// Validates the selection request body: a flat {provider, account, model}
// triple of non-empty strings.
function parseSelectionBody(body: unknown): ActiveModelSelection | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined
  }
  const { provider, account, model } = body as Record<string, unknown>
  if (
    typeof provider !== 'string' ||
    !provider ||
    typeof account !== 'string' ||
    !account ||
    typeof model !== 'string' ||
    !model
  ) {
    return undefined
  }
  return { provider, account, model }
}

function registerModelsRoute(app: AgentApp, session: AgentSession): void {
  app.get('/auth/models', async (c) => {
    const providers = await session.listAvailableModels()
    return c.json({ providers })
  })
}

function registerSelectionRoute(app: AgentApp, session: AgentSession): void {
  app.post('/auth/selection', async (c) => {
    const selection = parseSelectionBody(await readJsonBody(c))
    if (!selection) {
      return c.json({ error: 'expected {provider, account, model}' }, 400)
    }
    try {
      await session.setActiveSelection(selection)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return c.json({ error: message }, 404)
    }
    return noContent()
  })
}

// Signs out of every provider, sequentially: each logout awaits the previous
// one so the credential store is never touched by two logouts at once.
async function logoutEveryProvider(session: AgentSession): Promise<void> {
  const providers = await session.listProviders()
  await providers.reduce<Promise<void>>(
    (chain, provider) => chain.then(() => session.logout(provider.id)),
    Promise.resolve(),
  )
}

function registerLogoutRoute(app: AgentApp, session: AgentSession, login: LoginRegistry): void {
  app.post('/auth/logout', async (c) => {
    login.current?.controller.abort()
    const body = await readJsonBody(c)
    if (body === NO_JSON_BODY || body === undefined || body === null) {
      // No provider given: sign out of every provider.
      await logoutEveryProvider(session)
      return noContent()
    }
    const { provider } = body as { provider?: unknown }
    if (typeof provider !== 'string' || !provider) {
      return c.json({ error: 'expected {provider}' }, 400)
    }
    await session.logout(provider)
    return noContent()
  })
}

// Validates the delete-account request body: {provider, account} public-key
// pair of non-empty strings (the account key from /auth/status — never a
// store row id).
function parseAccountBody(body: unknown): { provider: string; account: string } | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined
  }
  const { provider, account } = body as Record<string, unknown>
  if (typeof provider !== 'string' || !provider || typeof account !== 'string' || !account) {
    return undefined
  }
  return { provider, account }
}

function registerDeleteAccountRoute(app: AgentApp, session: AgentSession): void {
  app.post('/auth/accounts/delete', async (c) => {
    const body = parseAccountBody(await readJsonBody(c))
    if (!body) {
      return c.json({ error: 'expected {provider, account}' }, 400)
    }
    const removed = await session.deleteAccount(body.provider, body.account)
    if (!removed) {
      return c.json({ error: `unknown ${body.provider} account: ${body.account}` }, 404)
    }
    return noContent()
  })
}

function registerProvidersRoute(app: AgentApp, session: AgentSession): void {
  app.get('/auth/providers', async (c) => {
    const providers = await session.listProviders()
    return c.json({ providers })
  })
}

// The login-lifecycle routes share the one-login-at-a-time registry: the
// SSE stream, its paste/select answer endpoints, and cancel.
function registerLoginLifecycleRoutes(
  app: AgentApp,
  session: AgentSession,
  login: LoginRegistry,
): void {
  registerLoginRoute(app, session, login)
  registerPasteRoute(app, login)
  registerSelectAnswerRoute(app, login)
  registerCancelRoute(app, login)
}

// The credential-store window: status bootstrap, logout (which also aborts
// an in-flight login), account deletion, and the provider catalog.
function registerCredentialRoutes(
  app: AgentApp,
  session: AgentSession,
  login: LoginRegistry,
): void {
  registerStatusRoute(app, session)
  registerLogoutRoute(app, session, login)
  registerDeleteAccountRoute(app, session)
  registerProvidersRoute(app, session)
}

/**
 * Register the auth routes on the app. One login may run at a time.
 *
 * @param {AgentApp} app - the Hono app.
 * @param {AgentSession} session - the credential session.
 * @returns {void}
 */
function registerAuthRoutes(app: AgentApp, session: AgentSession): void {
  const login: LoginRegistry = { current: undefined }
  registerLoginLifecycleRoutes(app, session, login)
  registerCredentialRoutes(app, session, login)
  registerModelsRoute(app, session)
  registerSelectionRoute(app, session)
}

export { registerAuthRoutes }
