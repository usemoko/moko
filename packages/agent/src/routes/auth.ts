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

const NO_SELECTION: null = JSON.parse('null')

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
