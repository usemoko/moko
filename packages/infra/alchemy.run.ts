import type { InferEnv } from '@alchemy.run/cloudflare'
import { URL as WorkerURL, Worker, providers, state } from '@alchemy.run/cloudflare'
import { Database } from '@alchemy.run/cloudflare/D1'
import 'varlock/auto-load'
import { Stack } from 'alchemy'
import { Redacted as redacted, String as configString } from 'effect/Config'
import { Effect } from 'effect/Effect'

// oxlint-disable-next-line eslint/new-cap
const db = Database('database', {
  migrations: '../../packages/db/src/migrations',
})

// oxlint-disable-next-line eslint/new-cap
const server = Worker('server', {
  main: '../../services/server/src/index.ts',
  compatibility: {
    flags: ['nodejs_compat'],
  },
  env: {
    DB: db,
    CORS_ORIGIN: configString('CORS_ORIGIN'),
    BETTER_AUTH_SECRET: redacted('BETTER_AUTH_SECRET'),
    BETTER_AUTH_URL: WorkerURL,
  },
  dev: {
    port: 3000,
  },
})

type ServerEnv = InferEnv<typeof server>

export { db, server, type ServerEnv }

// oxlint-disable-next-line eslint/new-cap
export default Stack(
  'moko',
  {
    providers: providers(),
    state: state(),
  },
  Effect.gen(function* mokoStack() {
    const serverWorker = yield* server

    return {
      server: serverWorker.url,
    }
  }),
)
