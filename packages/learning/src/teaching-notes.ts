import type { DatabaseSync } from 'node:sqlite'

import type { NoteScopeChoice, TeachingNote } from '@moko/agent-contract'
import { PROFILE_ENTRY_MAX_LENGTH } from '@moko/agent-contract/learner-profile'
import type { ProfileDialLink } from '@moko/agent-contract/learner-profile'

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
  dial?: string
  level?: string
  tag?: string
  quote: string
  text?: string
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

interface DialSetting {
  dial: TeachingDial
  level: AnyDialLevel
}

interface PendingPayload {
  choices: NoteScopeChoice[]
  setting: DialSetting | null
  tag?: string
  learnerText: string
  text: string
  userMessageId: number
}

interface NoteRow {
  id: string
  chat_id: string
  message_id: number
  kind: 'override' | 'pending'
  payload: string
  undone_at: number | null
}

type ScopeChoiceResult =
  | { ok: true; note: TeachingNote }
  | { ok: false; status: 400 | 404; error: string }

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
  chooseScope: (chatId: string, noteId: string, choice: NoteScopeChoice) => ScopeChoiceResult
}

const LOCAL_CUE = /\b(?:in|for) this (?:project|chat)\b/u
const GLOBAL_CUE =
  /\b(?:in|for|across) (?:every|all|all of) (?:my )?(?:chats?|projects?)\b|\beverywhere\b/u
const PERSISTENCE_CUE =
  /\b(?:from now on|going forward|from here on|for the rest of|always|never|every time|each time|any ?more)\b/u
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
    [LOCAL_CUE, GLOBAL_CUE, PERSISTENCE_CUE].some((cue) => cue.test(normalized))
  )
}

function dialSetting(proposal: OverrideNoteProposal): DialSetting | null | undefined {
  const { dial, level } = proposal
  if (dial === undefined && level === undefined) return null
  if (dial === undefined || level === undefined || !isDial(dial)) return undefined
  return isDialLevel(dial, level) ? { dial, level } : undefined
}

function toNote(row: NoteRow): TeachingNote {
  if (row.kind === 'pending') {
    const pending = JSON.parse(row.payload) as PendingPayload
    return {
      id: row.id,
      kind: 'pending',
      choices: pending.choices,
      text: pending.text,
      ...pending.setting,
      ...(pending.tag !== undefined ? { tag: pending.tag } : {}),
      undone: row.undone_at !== null,
    }
  }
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

  const writeOverride = (
    scope: PolicyScope,
    setting: DialSetting,
    rawTag: string | undefined,
  ): OverridePayload | undefined => {
    const tag = policy.normalizeTag(rawTag)
    const previous = policy.learnerLevel(scope, setting.dial, tag)
    const written = policy.setOverride(scope, {
      ...setting,
      ...(tag !== undefined ? { tag } : {}),
    })
    if (!written.ok) return undefined
    return {
      scope,
      ...setting,
      ...(tag !== undefined ? { tag } : {}),
      previous,
    }
  }

  const insertRow = (
    noteId: string,
    chatId: string,
    messageId: number,
    kind: NoteRow['kind'],
    payload: OverridePayload | PendingPayload,
  ): TeachingNote => {
    db.prepare(
      'INSERT INTO teaching_notes (id, chat_id, message_id, kind, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(noteId, chatId, messageId, kind, JSON.stringify(payload), Date.now())
    return toNote(readRow(chatId, noteId)!)
  }

  const saveToProfile = (
    chatId: string,
    messageId: number,
    noteId: string,
    request: {
      text: string
      learnerText: string
      setting: DialSetting | null
      userMessageId: number
    },
  ): TeachingNote | undefined =>
    profile.applyNote(
      {
        kind: 'profile-entry',
        id: noteId,
        entryKind: 'stated',
        text: request.text,
        quotes: [request.learnerText],
        attemptIds: [],
        category: 'preference',
        ...(request.setting !== null ? { dialLink: request.setting as ProfileDialLink } : {}),
      },
      {
        chatId,
        userMessageId: request.userMessageId,
        assistantMessageId: messageId,
        visibleAttemptIds: [],
        renderedEntryIds: [],
      },
    )

  const recordLasting = (
    chatId: string,
    messageId: number,
    learnerText: string,
    proposal: OverrideNoteProposal,
    turn: NoteTurnContext | undefined,
  ): TeachingNote | undefined => {
    const scope = policy.scopeForChat(chatId)
    const setting = dialSetting(proposal)
    if (scope === undefined || setting === undefined) return undefined
    if (!quotesLearner(proposal.quote, learnerText)) return undefined
    const quote = normalizeQuote(proposal.quote)
    if (LOCAL_CUE.test(quote)) {
      if (setting === null) return undefined
      const payload = writeOverride(scope, setting, proposal.tag)
      return payload === undefined
        ? undefined
        : insertRow(proposal.id, chatId, messageId, 'override', payload)
    }
    const text = proposal.text?.trim()
    if (text === undefined || text.length === 0 || text.length > PROFILE_ENTRY_MAX_LENGTH) {
      return undefined
    }
    if (turn === undefined) return undefined
    const request = {
      text,
      learnerText,
      setting,
      userMessageId: turn.userMessageId,
    }
    if (GLOBAL_CUE.test(quote)) return saveToProfile(chatId, messageId, proposal.id, request)
    const tag = setting === null ? undefined : policy.normalizeTag(proposal.tag)
    return insertRow(proposal.id, chatId, messageId, 'pending', {
      ...request,
      choices: setting === null ? ['all'] : [scope.kind, 'all'],
      ...(tag !== undefined ? { tag } : {}),
    })
  }

  const chooseScope = (
    chatId: string,
    noteId: string,
    choice: NoteScopeChoice,
  ): ScopeChoiceResult => {
    const row = readRow(chatId, noteId)
    if (row?.kind !== 'pending' || row.undone_at !== null) {
      return { ok: false, status: 404, error: `no pending note: ${noteId}` }
    }
    const pending = JSON.parse(row.payload) as PendingPayload
    if (!pending.choices.includes(choice)) {
      return {
        ok: false,
        status: 400,
        error: `note ${noteId} does not offer ${choice}`,
      }
    }
    if (choice === 'all') {
      const note = saveToProfile(chatId, row.message_id, noteId, pending)
      if (note === undefined) {
        return {
          ok: false,
          status: 400,
          error: 'could not add this to your Learner profile',
        }
      }
      db.prepare('DELETE FROM teaching_notes WHERE id = ?').run(noteId)
      return { ok: true, note }
    }
    const scope = policy.scopeForChat(chatId)
    if (scope?.kind !== choice || pending.setting === null) {
      return {
        ok: false,
        status: 400,
        error: `this chat is not in a ${choice} scope`,
      }
    }
    const payload = writeOverride(scope, pending.setting, pending.tag)
    if (payload === undefined) return { ok: false, status: 400, error: 'could not save override' }
    db.prepare("UPDATE teaching_notes SET kind = 'override', payload = ? WHERE id = ?").run(
      JSON.stringify(payload),
      noteId,
    )
    return { ok: true, note: toNote(readRow(chatId, noteId)!) }
  }

  return {
    record: (chatId, messageId, learnerText, proposal, turn) => {
      if (proposal.kind === 'override') {
        return recordLasting(chatId, messageId, learnerText, proposal, turn)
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
      if (row.undone_at === null && row.kind === 'override') {
        const payload = JSON.parse(row.payload) as OverridePayload
        if (policy.learnerLevel(payload.scope, payload.dial, payload.tag) === payload.level) {
          const target = {
            dial: payload.dial,
            ...(payload.tag !== undefined ? { tag: payload.tag } : {}),
          }
          if (payload.previous === null) policy.removeOverride(payload.scope, target)
          else policy.setOverride(payload.scope, { ...target, level: payload.previous })
        }
      }
      if (row.undone_at === null) {
        db.prepare('UPDATE teaching_notes SET undone_at = ? WHERE id = ?').run(Date.now(), noteId)
      }
      return toNote(readRow(chatId, noteId)!)
    },
    chooseScope,
  }
}

export { createTeachingNotes }
export type {
  NoteTurnContext,
  OverrideNoteProposal,
  ScopeChoiceResult,
  TeachingNoteProposal,
  TeachingNotes,
}
