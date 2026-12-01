/**
 * Grounding confirmation store (#97 wave 1).
 */

import { DatabaseSync } from 'node:sqlite'

import { createGroundingStore, migrateGrounding } from '@moko/learning/grounding'
import type { GroundingStore } from '@moko/learning/grounding'
import { describe, expect, it } from 'vite-plus/test'

const PROJECT_ID = '550e8400-e29b-41d4-a716-446655440010'

function openStore(): { db: DatabaseSync; store: GroundingStore } {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE projects (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      goal TEXT NOT NULL,
      path TEXT NOT NULL,
      next_step TEXT,
      created_at INTEGER NOT NULL
    );
  `)
  migrateGrounding(db)
  db.prepare(
    `INSERT INTO projects (id, title, goal, path, next_step, created_at)
     VALUES (?, 'T', 'G', '[]', NULL, 1)`,
  ).run(PROJECT_ID)
  return { db, store: createGroundingStore(db) }
}

describe('GroundingStore confirmation (#97)', () => {
  it('records confirmation per project and account; unknown project is false', () => {
    const { store } = openStore()
    expect(store.isConfirmed(PROJECT_ID, 'openai', 'oauth')).toBe(false)
    expect(store.confirm(PROJECT_ID, 'openai', 'oauth')).toBe(true)
    expect(store.isConfirmed(PROJECT_ID, 'openai', 'oauth')).toBe(true)
    expect(store.isConfirmed(PROJECT_ID, 'openai', 'other')).toBe(false)
    expect(store.isConfirmed(PROJECT_ID, 'kimi-coding', 'oauth')).toBe(false)
    expect(store.confirm('550e8400-e29b-41d4-a716-446655440099', 'openai', 'oauth')).toBe(false)
  })

  it('re-confirming the same triple stays confirmed', () => {
    const { store } = openStore()
    expect(store.confirm(PROJECT_ID, 'kimi-coding', 'key:abc')).toBe(true)
    expect(store.confirm(PROJECT_ID, 'kimi-coding', 'key:abc')).toBe(true)
    expect(store.isConfirmed(PROJECT_ID, 'kimi-coding', 'key:abc')).toBe(true)
  })
})
