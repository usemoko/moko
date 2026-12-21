/* oxlint-disable import/no-nodejs-modules -- local Node entry point */
import { randomBytes } from 'node:crypto'

import { serve } from '@hono/node-server'

import { createCardScheduler } from './chat-cards.js'
import { ENV } from './env.js'
import { createApp } from './server.js'
import { createAgentServices } from './services.js'

const managed = process.argv.includes('--managed')
const token = managed ? randomBytes(32).toString('base64url') : process.env.MOKO_AGENT_TOKEN

if (token === undefined || token === '') {
  console.error('MOKO_AGENT_TOKEN must be set for a standalone agent')
  process.exit(1)
}

const services = createAgentServices()
const app = createApp(services, token)
const cards = createCardScheduler(services)
cards.start()

const server = serve(
  {
    fetch: (request) => app.fetch(request),
    hostname: '127.0.0.1',
    port: managed ? 0 : ENV.AGENT_PORT,
  },
  (info) => {
    if (managed) {
      process.stdout.write(`${info.port} ${token}\n`)
    } else {
      console.log(`moko agent listening on http://127.0.0.1:${info.port}`)
    }
  },
)

if (managed) {
  process.stdin.on('end', () => {
    cards.stop()
    setTimeout(() => process.exit(0), 1000).unref()
    server.close(() => process.exit(0))
  })
  process.stdin.resume()
}
