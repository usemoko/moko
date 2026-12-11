import type { DatabaseSync } from 'node:sqlite'

interface ChatSharingStore {
  isEnabled: () => boolean
  set: (enabled: boolean) => void
}

function migrateChatSharing(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE projects ADD COLUMN match_terms TEXT NOT NULL DEFAULT '';
    CREATE TABLE chat_sharing (
      provider TEXT NOT NULL,
      account TEXT NOT NULL,
      enabled_at INTEGER NOT NULL,
      PRIMARY KEY (provider, account)
    );
  `)
}

function migrateGlobalChatSharing(db: DatabaseSync): void {
  db.exec(`
    DROP TABLE chat_sharing;
    CREATE TABLE chat_sharing (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled_at INTEGER NOT NULL
    );
  `)
}

function createChatSharingStore(db: DatabaseSync): ChatSharingStore {
  return {
    isEnabled: () => db.prepare('SELECT 1 FROM chat_sharing WHERE id = 1').get() !== undefined,
    set: (enabled) => {
      if (enabled) {
        db.prepare(
          'INSERT INTO chat_sharing (id, enabled_at) VALUES (1, ?) ON CONFLICT(id) DO NOTHING',
        ).run(Date.now())
      } else {
        db.prepare('DELETE FROM chat_sharing WHERE id = 1').run()
      }
    },
  }
}

export { createChatSharingStore, migrateChatSharing, migrateGlobalChatSharing }
export type { ChatSharingStore }
