import type { ContractRouterClient } from '@orpc/contract'
import { oc } from '@orpc/contract'
import { type } from 'arktype'

/**
 * Pure oRPC contract shared by the server (implementation) and the GUI
 * (typed client). This package must stay free of server-only dependencies so
 * importing it from the client can never leak server code into the bundle.
 */

const healthCheckContract = oc.input(type({})).output(type('"OK"'))

const privateDataContract = oc
  .input(type({}))
  .output(type({ message: 'string', user: type('unknown | null') }))

const userCountContract = oc.input(type({})).output(type({ count: 'number' }))

const appContract = {
  healthCheck: healthCheckContract,
  privateData: privateDataContract,
  userCount: userCountContract,
}

type AppContract = typeof appContract
type AppContractClient = ContractRouterClient<typeof appContract>

export { appContract, type AppContract, type AppContractClient }
