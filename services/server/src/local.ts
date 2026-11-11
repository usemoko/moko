/* oxlint-disable import/no-nodejs-modules -- local Node entry point */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

import { serve } from '@hono/node-server'
import { migrateLocalDb } from '@moko/db'

import { ENV } from './env'
import { createApp } from './server'
import { createServices } from './services'

const require = createRequire(import.meta.url)
const dbPackageRoot = dirname(require.resolve('@moko/db/package.json'))
const migrationsFolder = join(dbPackageRoot, 'src', 'migrations')

async function main() {
  const services = createServices(ENV)

  // Local mode: apply any pending migrations to the local SQLite file on
  // boot, so one command starts a working server. Migrations are recorded in
  // the database and only applied once.
  await migrateLocalDb(services.db, { migrationsFolder })

  const app = createApp(services)

  serve(
    {
      fetch: (request) => app.fetch(request),
      hostname: '127.0.0.1',
      port: ENV.PORT,
    },
    (info) => {
      console.log(`moko server listening on http://127.0.0.1:${info.port}`)
    },
  )
}

await main()
