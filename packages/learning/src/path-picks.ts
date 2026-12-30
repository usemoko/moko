import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import type { PathPickNote } from '@moko/agent-contract'

interface StoredPick {
  note: PathPickNote
  projectId: string
  previous: string
}

interface PathPicks {
  record: (
    chatId: string,
    projectId: string,
    pick: { milestoneId: string; outcome: string; previous: string },
  ) => PathPickNote | undefined
  read: (chatId: string, pickId: string) => StoredPick | undefined
  markUndone: (pickId: string) => void
  forChat: (chatId: string) => Map<number, PathPickNote[]>
}

interface PickRow {
  id: string
  message_id: number
  project_id: string
  milestone_id: string
  outcome: string
  previous_id: string
  undone_at: number | null
}

function migratePathPicks(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE path_picks (
      id TEXT PRIMARY KEY NOT NULL,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      milestone_id TEXT NOT NULL,
      outcome TEXT NOT NULL,
      previous_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      undone_at INTEGER
    );
    CREATE INDEX idx_path_picks_chat ON path_picks(chat_id, message_id);
  `)
}

function toNote(row: PickRow): PathPickNote {
  return {
    id: row.id,
    milestoneId: row.milestone_id,
    outcome: row.outcome,
    undone: row.undone_at !== null,
  }
}

const COLUMNS = 'id, message_id, project_id, milestone_id, outcome, previous_id, undone_at'

function createPathPicks(db: DatabaseSync): PathPicks {
  return {
    record: (chatId, projectId, pick) => {
      const message = db
        .prepare(
          "SELECT id FROM messages WHERE chat_id = ? AND role = 'assistant' ORDER BY id DESC LIMIT 1",
        )
        .get(chatId) as { id: number } | undefined
      if (message === undefined) return undefined
      const id = randomUUID()
      db.prepare(
        `INSERT INTO path_picks
           (id, chat_id, message_id, project_id, milestone_id, outcome, previous_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        chatId,
        message.id,
        projectId,
        pick.milestoneId,
        pick.outcome,
        pick.previous,
        Date.now(),
      )
      return { id, milestoneId: pick.milestoneId, outcome: pick.outcome, undone: false }
    },
    read: (chatId, pickId) => {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM path_picks WHERE chat_id = ? AND id = ?`)
        .get(chatId, pickId) as PickRow | undefined
      return row === undefined
        ? undefined
        : { note: toNote(row), projectId: row.project_id, previous: row.previous_id }
    },
    markUndone: (pickId) => {
      db.prepare('UPDATE path_picks SET undone_at = ? WHERE id = ? AND undone_at IS NULL').run(
        Date.now(),
        pickId,
      )
    },
    forChat: (chatId) => {
      const rows = db
        .prepare(`SELECT ${COLUMNS} FROM path_picks WHERE chat_id = ? ORDER BY created_at ASC`)
        .all(chatId) as unknown as PickRow[]
      const byMessage = new Map<number, PathPickNote[]>()
      for (const row of rows) {
        byMessage.set(row.message_id, [...(byMessage.get(row.message_id) ?? []), toNote(row)])
      }
      return byMessage
    },
  }
}

export { createPathPicks, migratePathPicks }
export type { PathPicks }
