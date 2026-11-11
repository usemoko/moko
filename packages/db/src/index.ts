/// <reference types="@cloudflare/workers-types" />
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { drizzle as drizzleLibsql } from 'drizzle-orm/libsql'

import type { Database } from './database'
import { relations } from './relations'

export type DbDriver = { d1: D1Database } | { sqlite: string }

export function createDb(driver: DbDriver): Database {
  if ('sqlite' in driver) {
    return drizzleLibsql(`file:${driver.sqlite}`, { relations })
  }
  return drizzleD1(driver.d1, { relations }) as unknown as Database
}

export type { Database } from './database'
