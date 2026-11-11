import type { LibSQLDatabase } from 'drizzle-orm/libsql'

import type { relations } from './relations'

/**
 * The drizzle-typed database client returned by `createDb`.
 *
 * One client type serves both drivers (Cloudflare D1 in production, local
 * SQLite file in development); the sqlite dialect is used throughout.
 */
export type Database = LibSQLDatabase<typeof relations>
