import type { AppContractClient } from '@moko/contract'
import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/fetch'

const serverUrl = import.meta.env.VITE_SERVER_URL ?? 'http://127.0.0.1:8787'

const link = new RPCLink({
  url: `${serverUrl}/rpc`,
})

/** Typed oRPC client for the app contract, served by the local dev server. */
export const orpc: AppContractClient = createORPCClient(link)
