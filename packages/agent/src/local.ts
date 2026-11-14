/* oxlint-disable import/no-nodejs-modules -- local Node entry point */
import { serve } from '@hono/node-server'

import { ENV } from './env.js'
import { createAgentServer } from './server.js'

const app = createAgentServer()

serve(
  {
    fetch: (request) => app.fetch(request),
    hostname: '127.0.0.1',
    port: ENV.AGENT_PORT,
  },
  (info) => {
    console.log(`moko agent listening on http://127.0.0.1:${info.port}`)
  },
)
