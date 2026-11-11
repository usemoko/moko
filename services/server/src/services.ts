import { createAuth as createConfiguredAuth } from '@moko/auth'
import type { Database } from '@moko/db'
import { createDb } from '@moko/db'

import { ENV } from './env.server'

function getDb(): Database {
  return createDb({ d1: ENV.DB })
}
async function createAuth(database?: Database) {
  return createConfiguredAuth(ENV, database ?? (await getDb()))
}

export { createAuth, getDb }
