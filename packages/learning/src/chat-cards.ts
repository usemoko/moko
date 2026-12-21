import type { DatabaseSync } from 'node:sqlite'

import type { ChatMessage } from '@moko/agent-contract'

import { heldWith } from './chat-reads.js'
import type { ChatSharingStore } from './chat-sharing.js'

interface StoredChatCard {
  text: string
  provider: string
  account: string
  coversMessageId: number
  builtAt: number
  fresh: boolean
}

interface CardSource {
  chatId: string
  projectId: string | undefined
  title: string
  messages: readonly ChatMessage[]
  lastMessageId: number
  builder: { provider: string; account: string; model: string } | undefined
  firstCard: boolean
  threads: string[]
}

interface CardToSave {
  text: string
  provider: string
  account: string
  coversMessageId: number
  builtAt: number
  thread?: string | null
}

interface ChatCardStore {
  forChat: (chatId: string) => StoredChatCard | undefined
  threadOf: (chatId: string) => string | null
  setThread: (chatId: string, thread: string | null) => void
  pending: (idleBefore: number) => string[]
  source: (chatId: string) => CardSource | undefined
  save: (chatId: string, card: CardToSave) => boolean
}

interface ChatReader {
  chatSharing: ChatSharingStore
  readChat: (
    chatId: string,
    options: { forProvider: true },
  ) => { messages: readonly ChatMessage[] } | undefined
}

function migrateChatCards(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE chats ADD COLUMN thread TEXT;
    CREATE TABLE chat_cards (
      chat_id TEXT PRIMARY KEY NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      provider TEXT NOT NULL,
      account TEXT NOT NULL,
      covers_message_id INTEGER NOT NULL,
      built_at INTEGER NOT NULL
    );
  `)
}

function createChatCardStore(db: DatabaseSync, reader: ChatReader): ChatCardStore {
  const lastMessageId = (chatId: string): number =>
    (
      db
        .prepare('SELECT MAX(id) AS id FROM messages WHERE chat_id = ? AND reused_evidence = 0')
        .get(chatId) as { id: number | null }
    ).id ?? 0

  const threadsIn = (projectId: string, exceptChatId: string): string[] =>
    (
      db
        .prepare(
          `SELECT DISTINCT thread FROM chats
           WHERE project_id = ? AND id != ? AND thread IS NOT NULL ORDER BY thread`,
        )
        .all(projectId, exceptChatId) as { thread: string }[]
    ).map((row) => row.thread)

  const forChat = (chatId: string): StoredChatCard | undefined => {
    const row = db.prepare('SELECT * FROM chat_cards WHERE chat_id = ?').get(chatId) as
      | {
          text: string
          provider: string
          account: string
          covers_message_id: number
          built_at: number
        }
      | undefined
    if (row === undefined) return undefined
    return {
      text: row.text,
      provider: row.provider,
      account: row.account,
      coversMessageId: row.covers_message_id,
      builtAt: row.built_at,
      fresh: row.covers_message_id === lastMessageId(chatId),
    }
  }

  return {
    forChat,
    threadOf: (chatId) =>
      (
        db.prepare('SELECT thread FROM chats WHERE id = ?').get(chatId) as
          | { thread: string | null }
          | undefined
      )?.thread ?? null,
    setThread: (chatId, thread) => {
      db.prepare('UPDATE chats SET thread = ? WHERE id = ?').run(thread, chatId)
    },
    pending: (idleBefore) =>
      (
        db
          .prepare(
            `SELECT c.id FROM chats c
             JOIN (
               SELECT chat_id, MAX(id) AS last_id, MAX(created_at) AS last_at
               FROM messages WHERE reused_evidence = 0 GROUP BY chat_id
             ) m ON m.chat_id = c.id
             LEFT JOIN chat_cards k ON k.chat_id = c.id
             WHERE m.last_at <= ? AND (k.chat_id IS NULL OR k.covers_message_id != m.last_id)
             ORDER BY m.last_at ASC`,
          )
          .all(idleBefore) as { id: string }[]
      ).map((row) => row.id),
    source: (chatId) => {
      const chat = db.prepare('SELECT title, project_id FROM chats WHERE id = ?').get(chatId) as
        | { title: string; project_id: string | null }
        | undefined
      const detail = reader.readChat(chatId, { forProvider: true })
      if (chat === undefined || detail === undefined || detail.messages.length === 0) {
        return undefined
      }
      const reply = detail.messages.findLast(
        (message) => message.role === 'assistant' && message.provider && message.account,
      )
      const last =
        reply?.role === 'assistant' && reply.provider && reply.account
          ? { provider: reply.provider, account: reply.account, model: reply.model ?? '' }
          : undefined
      const builder =
        last !== undefined && (reader.chatSharing.isEnabled() || heldWith(detail.messages, last))
          ? last
          : undefined
      return {
        chatId,
        projectId: chat.project_id ?? undefined,
        title: chat.title,
        messages: detail.messages,
        lastMessageId: lastMessageId(chatId),
        builder,
        firstCard: forChat(chatId) === undefined,
        threads: chat.project_id === null ? [] : threadsIn(chat.project_id, chatId),
      }
    },
    save: (chatId, card) => {
      const chat = db.prepare('SELECT project_id FROM chats WHERE id = ?').get(chatId) as
        | { project_id: string | null }
        | undefined
      if (chat === undefined) return false
      const first = forChat(chatId) === undefined
      db.prepare(
        `INSERT INTO chat_cards (chat_id, text, provider, account, covers_message_id, built_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(chat_id) DO UPDATE SET text = excluded.text, provider = excluded.provider,
           account = excluded.account, covers_message_id = excluded.covers_message_id,
           built_at = excluded.built_at`,
      ).run(chatId, card.text, card.provider, card.account, card.coversMessageId, card.builtAt)
      if (first && chat.project_id !== null && card.thread) {
        const wanted = card.thread.trim().toLowerCase()
        const label = threadsIn(chat.project_id, chatId).find(
          (known) => known.toLowerCase() === wanted,
        )
        if (label !== undefined) {
          db.prepare('UPDATE chats SET thread = ? WHERE id = ?').run(label, chatId)
        }
      }
      return true
    },
  }
}

export { createChatCardStore, migrateChatCards }
export type { CardSource, CardToSave, ChatCardStore, StoredChatCard }
