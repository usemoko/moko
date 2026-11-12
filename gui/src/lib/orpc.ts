import type { AppContractClient } from '@moko/contract'
import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/fetch'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'

import { getToken } from './auth'

const serverUrl = import.meta.env.VITE_SERVER_URL ?? 'http://127.0.0.1:8787'

const link = new RPCLink({
  url: `${serverUrl}/rpc`,
  // Authenticated calls carry the bearer token from the auth store; the
  // server rewrites it to the session cookie via better-auth's bearer plugin.
  headers: () => {
    const token = getToken()
    return token ? { authorization: `Bearer ${token}` } : {}
  },
})

/** Typed oRPC client for the app contract, served by the server in local mode. */
const orpc: AppContractClient = createORPCClient(link)

/**
 * Typed TanStack Query utilities for the app contract.
 *
 * Components call queries/mutations via `orpcQuery.<procedure>.queryOptions({ input })`
 * or `orpcQuery.<procedure>.mutationOptions()` and invalidate with
 * `orpcQuery.<procedure>.key({ input })`.
 */
const orpcQuery = createTanstackQueryUtils(orpc)

export { orpc, orpcQuery, serverUrl }
