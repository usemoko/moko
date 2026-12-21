import type { DatabaseSync } from 'node:sqlite'

import type { ChatMessage, ChatSummary } from '@moko/agent-contract'

import type { ChatCardStore, StoredChatCard } from './chat-cards.js'
import type { ChatSharingStore } from './chat-sharing.js'

interface SiblingScope {
  provider?: string
  account?: string
  excludeChatId?: string
  omitGrounded?: boolean
}

interface SiblingChat {
  id: string
  title: string
  createdAt: number
  lastActivityAt: number
  thread: string | null
  card?: StoredChatCard
  messages: readonly ChatMessage[]
}

interface SiblingChats {
  chats: SiblingChat[]
  hidden: number
}

interface SiblingHit {
  chatId: string
  title: string
  role: 'user' | 'assistant'
  createdAt: number
  snippet: string
}

interface ChatSource {
  chatSharing: ChatSharingStore
  chatCards: ChatCardStore
  listChats: () => ChatSummary[]
  readChat: (
    chatId: string,
    options: { forProvider: true },
  ) => { messages: readonly ChatMessage[] } | undefined
}

const SEARCH_SNIPPET_TOKENS = 24

function migrateChatSearch(db: DatabaseSync): void {
  db.exec(`
    CREATE VIRTUAL TABLE message_search USING fts5(
      text,
      content = 'messages',
      content_rowid = 'id',
      tokenize = 'porter unicode61'
    );
    CREATE TRIGGER message_search_insert AFTER INSERT ON messages BEGIN
      INSERT INTO message_search (rowid, text) VALUES (new.id, new.text);
    END;
    CREATE TRIGGER message_search_delete AFTER DELETE ON messages BEGIN
      INSERT INTO message_search (message_search, rowid, text) VALUES ('delete', old.id, old.text);
    END;
    CREATE TRIGGER message_search_update AFTER UPDATE OF text ON messages BEGIN
      INSERT INTO message_search (message_search, rowid, text) VALUES ('delete', old.id, old.text);
      INSERT INTO message_search (rowid, text) VALUES (new.id, new.text);
    END;
    INSERT INTO message_search (message_search) VALUES ('rebuild');
  `)
}

function heldWith(messages: readonly ChatMessage[], scope: SiblingScope): boolean {
  const replies = messages.filter((message) => message.role === 'assistant')
  return (
    scope.provider !== undefined &&
    scope.account !== undefined &&
    replies.length > 0 &&
    replies.every((reply) => reply.provider === scope.provider && reply.account === scope.account)
  )
}

function visibleSiblingChats(
  source: ChatSource,
  projectId: string,
  scope: SiblingScope,
): SiblingChats {
  const shareAll = source.chatSharing.isEnabled()
  let hidden = 0
  const chats = source
    .listChats()
    .filter((chat) => chat.projectId === projectId && chat.id !== scope.excludeChatId)
    .flatMap((chat) => {
      const detail = source.readChat(chat.id, { forProvider: true })
      if (detail === undefined || detail.messages.length === 0) return []
      if (!shareAll && !heldWith(detail.messages, scope)) {
        hidden += 1
        return []
      }
      const messages =
        scope.omitGrounded === true
          ? detail.messages.filter(
              (message) => message.role !== 'assistant' || message.grounding?.kind !== 'grounded',
            )
          : detail.messages
      if (messages.length === 0) return []
      const card = scope.omitGrounded === true ? undefined : source.chatCards.forChat(chat.id)
      return [
        {
          id: chat.id,
          title: chat.title,
          createdAt: chat.createdAt,
          lastActivityAt: chat.lastActivityAt ?? chat.createdAt,
          thread: source.chatCards.threadOf(chat.id),
          ...(card === undefined ? {} : { card }),
          messages,
        },
      ]
    })
  return { chats, hidden }
}

function projectRecapVisible(source: ChatSource, projectId: string, scope: SiblingScope): boolean {
  return (
    source.chatSharing.isEnabled() || visibleSiblingChats(source, projectId, scope).hidden === 0
  )
}

function visibleSiblingChat(
  source: ChatSource,
  chatId: string,
  scope: SiblingScope,
): SiblingChat | undefined {
  const projectId = source.listChats().find((chat) => chat.id === chatId)?.projectId
  if (projectId === undefined) return undefined
  return visibleSiblingChats(source, projectId, scope).chats.find((chat) => chat.id === chatId)
}

function matchExpression(query: string): string | undefined {
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [])]
  return terms.length === 0 ? undefined : terms.map((term) => `"${term}"`).join(' OR ')
}

interface HitRow {
  chat_id: string
  role: 'user' | 'assistant'
  created_at: number
  snippet: string
}

function searchSiblingChats(
  db: DatabaseSync,
  source: ChatSource,
  projectId: string,
  scope: SiblingScope,
  query: string,
  limit: number,
): SiblingHit[] {
  const match = matchExpression(query)
  if (match === undefined) return []
  const visible = new Map(
    visibleSiblingChats(source, projectId, scope).chats.map((chat) => [chat.id, chat]),
  )
  if (visible.size === 0) return []
  const ids = [...visible.keys()]
  const rows = db
    .prepare(
      `SELECT m.chat_id, m.role, m.created_at,
         snippet(message_search, 0, '', '', '…', ${SEARCH_SNIPPET_TOKENS}) AS snippet
       FROM message_search
       JOIN messages m ON m.id = message_search.rowid
       WHERE message_search MATCH ?
         AND m.reused_evidence = 0
         AND m.chat_id IN (${ids.map(() => '?').join(', ')})
         ${scope.omitGrounded === true ? "AND (m.role = 'user' OR m.grounding IS NULL OR m.grounding NOT LIKE '%\"grounded\"%')" : ''}
       ORDER BY bm25(message_search), m.created_at DESC
       LIMIT ?`,
    )
    .all(match, ...ids, limit) as unknown as HitRow[]
  return rows.map((row) => ({
    chatId: row.chat_id,
    title: visible.get(row.chat_id)?.title ?? '',
    role: row.role,
    createdAt: row.created_at,
    snippet: row.snippet,
  }))
}

export {
  heldWith,
  migrateChatSearch,
  projectRecapVisible,
  searchSiblingChats,
  visibleSiblingChat,
  visibleSiblingChats,
}
export type { ChatSource, SiblingChat, SiblingChats, SiblingHit, SiblingScope }
