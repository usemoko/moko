import type { DatabaseSync } from 'node:sqlite'

import type { TeachingNote } from '@moko/agent-contract'

import type {
  LearnerProfileStore,
  ProfileNoteContext,
  ProfileNoteProposal,
} from './learner-profile.js'
import { isDialLevel } from './policy-renderer.js'
import type { AnyDialLevel, TeachingDial } from './policy-renderer.js'
import { isDial } from './teaching-policy.js'
import type { PolicyScope, TeachingPolicyStore } from './teaching-policy.js'

interface OverrideNoteProposal {
  kind: 'override'
  id: string
  dial: string
  level: string
  tag?: string
  quote: string
}

type TeachingNoteProposal = OverrideNoteProposal | ProfileNoteProposal

type NoteTurnContext = Omit<ProfileNoteContext, 'chatId' | 'assistantMessageId'>

interface OverridePayload {
  scope: PolicyScope
  dial: TeachingDial
  level: AnyDialLevel
  tag?: string
  previous: AnyDialLevel | null
}

interface NoteRow {
  id: string
  chat_id: string
  message_id: number
  kind: 'override'
  payload: string
  undone_at: number | null
}

interface TeachingNotes {
  record: (
    chatId: string,
    messageId: number,
    learnerText: string,
    proposal: TeachingNoteProposal,
    turn?: NoteTurnContext,
  ) => TeachingNote | undefined
  read: (chatId: string, noteId: string) => TeachingNote | undefined
  forChat: (chatId: string) => Map<number, TeachingNote[]>
  undo: (chatId: string, noteId: string) => TeachingNote | undefined
}

const PERSISTENCE_CUE =
  /\b(?:from now on|going forward|from here on|for the rest of|always|never|every time|each time|any ?more|in this (?:project|chat)|for this (?:project|chat))\b/u
const MIN_QUOTE_WORDS = 3

function normalizeQuote(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/gu, "'")
    .replace(/[“”"]/gu, '')
    .replace(/[.!?,;:]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

function quotesLearner(quote: string, learnerText: string): boolean {
  const normalized = normalizeQuote(quote)
  return (
    normalized.split(' ').length >= MIN_QUOTE_WORDS &&
    normalizeQuote(learnerText).includes(normalized) &&
    PERSISTENCE_CUE.test(normalized)
  )
}

function toNote(row: NoteRow): TeachingNote {
  const payload = JSON.parse(row.payload) as OverridePayload
  return {
    id: row.id,
    kind: row.kind,
    scope: payload.scope.kind,
    dial: payload.dial,
    level: payload.level,
    ...(payload.tag !== undefined ? { tag: payload.tag } : {}),
    undone: row.undone_at !== null,
  }
}

function createTeachingNotes(
  db: DatabaseSync,
  policy: TeachingPolicyStore,
  profile: LearnerProfileStore,
): TeachingNotes {
  const profileNote = (chatId: string, noteId: string): TeachingNote | undefined =>
    profile.notesForChatNote(chatId, noteId)

  const readRow = (chatId: string, noteId: string): NoteRow | undefined =>
    db.prepare('SELECT * FROM teaching_notes WHERE chat_id = ? AND id = ?').get(chatId, noteId) as
      | NoteRow
      | undefined

  const recordOverride = (
    chatId: string,
    messageId: number,
    learnerText: string,
    proposal: OverrideNoteProposal,
  ): TeachingNote | undefined => {
    const scope = policy.scopeForChat(chatId)
    if (scope === undefined || !isDial(proposal.dial)) return undefined
    const { dial, level } = proposal
    if (!isDialLevel(dial, level)) return undefined
    if (!quotesLearner(proposal.quote, learnerText)) return undefined
    const tag = policy.normalizeTag(proposal.tag)
    const previous = policy.learnerLevel(scope, dial, tag)
    const written = policy.setOverride(scope, {
      dial,
      level,
      ...(tag !== undefined ? { tag } : {}),
    })
    if (!written.ok) return undefined
    const payload: OverridePayload = {
      scope,
      dial,
      level,
      ...(tag !== undefined ? { tag } : {}),
      previous,
    }
    db.prepare(
      'INSERT INTO teaching_notes (id, chat_id, message_id, kind, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(proposal.id, chatId, messageId, 'override', JSON.stringify(payload), Date.now())
    return toNote(readRow(chatId, proposal.id)!)
  }

  return {
    record: (chatId, messageId, learnerText, proposal, turn) => {
      if (proposal.kind === 'override') {
        return recordOverride(chatId, messageId, learnerText, proposal)
      }
      if (turn === undefined) return undefined
      return profile.applyNote(proposal, { ...turn, chatId, assistantMessageId: messageId })
    },
    read: (chatId, noteId) => {
      const row = readRow(chatId, noteId)
      return row === undefined ? profileNote(chatId, noteId) : toNote(row)
    },
    forChat: (chatId) => {
      const rows = db
        .prepare('SELECT * FROM teaching_notes WHERE chat_id = ? ORDER BY rowid ASC')
        .all(chatId) as unknown as NoteRow[]
      const byMessage = new Map<number, TeachingNote[]>()
      for (const row of rows) {
        byMessage.set(row.message_id, [...(byMessage.get(row.message_id) ?? []), toNote(row)])
      }
      for (const [messageId, notes] of profile.notesForChat(chatId)) {
        byMessage.set(messageId, [...(byMessage.get(messageId) ?? []), ...notes])
      }
      return byMessage
    },
    undo: (chatId, noteId) => {
      const row = readRow(chatId, noteId)
      if (row === undefined) {
        if (profileNote(chatId, noteId) === undefined) return undefined
        profile.undoNote(noteId)
        return profileNote(chatId, noteId)
      }
      if (row.undone_at === null) {
        const payload = JSON.parse(row.payload) as OverridePayload
        if (policy.learnerLevel(payload.scope, payload.dial, payload.tag) === payload.level) {
          const target = {
            dial: payload.dial,
            ...(payload.tag !== undefined ? { tag: payload.tag } : {}),
          }
          if (payload.previous === null) policy.removeOverride(payload.scope, target)
          else policy.setOverride(payload.scope, { ...target, level: payload.previous })
        }
        db.prepare('UPDATE teaching_notes SET undone_at = ? WHERE id = ?').run(Date.now(), noteId)
      }
      return toNote(readRow(chatId, noteId)!)
    },
  }
}

export { createTeachingNotes }
export type { NoteTurnContext, OverrideNoteProposal, TeachingNoteProposal, TeachingNotes }
