import { createAuth as createConfiguredAuth } from '@moko/auth'
import { type Database, createDb } from '@moko/db'

import { ENV } from './env.server'

export function getDb(): Database {
  return createDb({ d1: ENV.DB })
}
export async function createAuth(database?: Database) {
  return createConfiguredAuth(ENV, database ?? (await getDb()))
}
