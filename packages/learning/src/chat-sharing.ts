import type { DatabaseSync } from 'node:sqlite'

interface ChatSharingAccount {
  provider: string
  account: string
}

interface ChatSharingStore {
  isEnabled: (provider: string, account: string) => boolean
  set: (provider: string, account: string, enabled: boolean) => void
  list: () => ChatSharingAccount[]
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

function createChatSharingStore(db: DatabaseSync): ChatSharingStore {
  return {
    isEnabled: (provider, account) =>
      db
        .prepare('SELECT 1 FROM chat_sharing WHERE provider = ? AND account = ?')
        .get(provider, account) !== undefined,
    set: (provider, account, enabled) => {
      if (enabled) {
        db.prepare(
          `INSERT INTO chat_sharing (provider, account, enabled_at) VALUES (?, ?, ?)
           ON CONFLICT(provider, account) DO NOTHING`,
        ).run(provider, account, Date.now())
      } else {
        db.prepare('DELETE FROM chat_sharing WHERE provider = ? AND account = ?').run(
          provider,
          account,
        )
      }
    },
    list: () =>
      db
        .prepare('SELECT provider, account FROM chat_sharing ORDER BY enabled_at')
        .all() as unknown as ChatSharingAccount[],
  }
}

export { createChatSharingStore, migrateChatSharing }
export type { ChatSharingAccount, ChatSharingStore }
