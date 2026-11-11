import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Client, ResultSet } from '@libsql/client'
import { createClient } from '@libsql/client'
import { migrate as migrateD1 } from 'drizzle-orm/d1/migrator'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { Database } from '../src/index.ts'
import { createDb } from '../src/index.ts'
import { user } from '../src/schema/auth.ts'

const migrationsFolder = fileURLToPath(new URL('../src/migrations', import.meta.url))

type FakeStatement = D1PreparedStatement
type StatementRunner = () => Promise<ResultSet>

function prepareStatement(client: Client, query: string): FakeStatement {
  const exec =
    (args: unknown[]): StatementRunner =>
    () =>
      client.execute({ sql: query, args })
  return {
    bind: (...args: unknown[]) => {
      const run = exec(args)
      return {
        run,
        raw: async () => {
          const result = await run()
          return result.rows.map((row) => Object.values(row))
        },
        all: async () => {
          const result = await run()
          return { results: result.rows }
        },
        first: async () => {
          const result = await run()
          return result.rows[0]
        },
      }
    },
  } as unknown as FakeStatement
}

function createFakeD1(): D1Database {
  const client = createClient({ url: ':memory:' })
  return {
    prepare: (query: string) => prepareStatement(client, query),
    batch: (statements: { run: StatementRunner }[]) =>
      Promise.all(
        statements.map(async (stmt) => {
          const result = await stmt.run()
          return { results: result.rows, success: true, meta: {} }
        }),
      ),
  } as unknown as D1Database
}

async function insertAndRead(db: Database, values: { id: string; name: string; email: string }) {
  await db.insert(user).values(values)
  const rows = await db.select().from(user)
  return rows
}

describe('createDb with a local SQLite file', () => {
  let dir = ''

  afterEach(async () => {
    if (dir) {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('applies migrations from empty and round-trips a write/read', async () => {
    dir = await mkdtemp(join(tmpdir(), 'moko-db-'))
    const db = createDb({ sqlite: join(dir, 'local.db') })

    await migrate(db, { migrationsFolder })

    const rows = await insertAndRead(db, {
      id: 'user_1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: 'user_1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      emailVerified: false,
    })
  })

  it('returns the same typed client for a D1 binding', async () => {
    const db = createDb({ d1: createFakeD1() })

    await migrateD1(db, { migrationsFolder })

    const rows = await insertAndRead(db, {
      id: 'user_2',
      name: 'Grace Hopper',
      email: 'grace@example.com',
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: 'user_2',
      name: 'Grace Hopper',
      email: 'grace@example.com',
      emailVerified: false,
    })
  })
})
