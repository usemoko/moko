import { arktypeValidator } from '@hono/arktype-validator'
import { ExecutionConsentUpdate, ExecutionSetup } from '@moko/agent-contract/execution-setup'

import type { ExecutionSetupService } from '../runner/execution-setup.js'
import { checked, factory, failOnInvalid, normalizeJsonBody } from './shared.js'

function createExecutionSetupHandlers(setup: ExecutionSetupService) {
  return {
    read: factory.createHandlers((c) => c.json(checked(ExecutionSetup, setup.read()))),

    detect: factory.createHandlers(async (c) =>
      c.json(checked(ExecutionSetup, await setup.detect())),
    ),

    consent: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ExecutionConsentUpdate, failOnInvalid),
      (c) => c.json(checked(ExecutionSetup, setup.setConsent(c.req.valid('json').consented))),
    ),
  }
}

export { createExecutionSetupHandlers }
