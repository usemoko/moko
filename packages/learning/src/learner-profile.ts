import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import {
  PROFILE_ENTRY_MAX_LENGTH,
  PROFILE_OBSERVED_CAP,
  PROFILE_STATED_CAP,
} from '@moko/agent-contract/learner-profile'
import type {
  ProfileTeachingNote,
  LearnerProfile,
  ProfileDialLink,
  ProfileEntry,
  ProfileEntryKind,
  ProfileEvidence,
  ProfileStatedCategory,
} from '@moko/agent-contract/learner-profile'

import { isDialLevel } from './policy-renderer.js'
import type { AnyDialLevel, TeachingDial } from './policy-renderer.js'

const DAY_MS = 86_400_000
const STALE_AFTER_MS: Record<ProfileEntryKind, number> = {
  stated: 180 * DAY_MS,
  observed: 90 * DAY_MS,
}
const OVERLAP_WORDS = 8
const MIN_QUOTE_LENGTH = 3
const EXCERPT_LENGTH = 160
const WORD = /[\p{L}\p{N}]+/gu
const DEFAULT_STATED_CATEGORY: ProfileStatedCategory = 'preference'

type ProfileNoteProposal =
  | {
      kind: 'profile-entry'
      id: string
      entryKind: ProfileEntryKind
      text: string
      quotes: string[]
      attemptIds: string[]
      entryId?: string
      category?: ProfileStatedCategory
      dialLink?: ProfileDialLink
    }
  | { kind: 'profile-merge'; id: string; entryIds: [string, string]; text: string }

interface ProfileNoteContext {
  chatId: string
  userMessageId: number
  assistantMessageId: number
  visibleAttemptIds: readonly string[]
  renderedEntryIds: readonly string[]
}

interface PromptProfileEntry {
  id: string
  kind: ProfileEntryKind
  text: string
}

interface ActiveProfileEntry {
  id: string
  kind: ProfileEntryKind
  text: string
  confidence?: 'supported'
  category?: ProfileStatedCategory
  dialLink?: ProfileDialLink
}

interface ProfileDialLinkEntry {
  entryId: string
  dial: TeachingDial
  level: AnyDialLevel
}

type ProfileWriteResult = { ok: true; entry: ProfileEntry } | { ok: false; error: string }

interface LearnerProfileStore {
  read: () => LearnerProfile
  isPaused: () => boolean
  setPaused: (paused: boolean) => LearnerProfile
  activeEntries: () => ActiveProfileEntry[]
  promptEntries: () => PromptProfileEntry[]
  dialLinks: () => ProfileDialLinkEntry[]
  create: (input: StatedEntryInput) => ProfileWriteResult
  update: (
    entryId: string,
    input: { text?: string; category?: ProfileStatedCategory; dialLink?: ProfileDialLink | null },
  ) => ProfileWriteResult | undefined
  reconfirm: (entryId: string) => ProfileEntry | undefined
  remove: (entryId: string) => boolean
  dismiss: (entryId: string) => boolean | 'not-observed'
  unmerge: (entryId: string) => boolean
  undoNote: (noteId: string) => boolean
  readNote: (noteId: string) => ProfileTeachingNote | undefined
  notesForChat: (chatId: string) => Map<number, ProfileTeachingNote[]>
  notesForChatNote: (chatId: string, noteId: string) => ProfileTeachingNote | undefined
  applyNote: (
    note: ProfileNoteProposal,
    context: ProfileNoteContext,
  ) => ProfileTeachingNote | undefined
}

interface StatedEntryInput {
  text: string
  category?: ProfileStatedCategory
  dialLink?: ProfileDialLink
}

interface EntryRow {
  id: string
  kind: ProfileEntryKind
  text: string
  category: ProfileStatedCategory | null
  dial: string | null
  level: string | null
  merged_into: string | null
  created_at: number
  fresh_at: number
}

interface NoteRow {
  id: string
  kind: ProfileTeachingNote['kind']
  entry_id: string
  entry_kind: ProfileEntryKind
  text: string
  disclosure: number
  message_id: number | null
  undone_at: number | null
}

interface EvidenceRow {
  message_id: number | null
  attempt_id: string | null
  chat_id: string
  chat_title: string
  excerpt: string
}

function migrateLearnerProfile(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE profile_entries (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('stated', 'observed')),
      text TEXT NOT NULL,
      dial TEXT,
      level TEXT,
      merged_into TEXT REFERENCES profile_entries(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      fresh_at INTEGER NOT NULL,
      CHECK ((dial IS NULL) = (level IS NULL)),
      CHECK (kind = 'stated' OR dial IS NULL)
    );
    CREATE INDEX idx_profile_entries_merged_into ON profile_entries(merged_into);

    CREATE TABLE profile_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id TEXT NOT NULL REFERENCES profile_entries(id) ON DELETE CASCADE,
      note_id TEXT,
      message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE,
      attempt_id TEXT REFERENCES practice_attempts(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      CHECK ((message_id IS NULL) <> (attempt_id IS NULL))
    );
    CREATE INDEX idx_profile_evidence_entry ON profile_evidence(entry_id);

    CREATE TABLE profile_notes (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('profile-entry', 'profile-evidence', 'profile-merge')),
      entry_id TEXT NOT NULL,
      entry_kind TEXT NOT NULL CHECK (entry_kind IN ('stated', 'observed')),
      text TEXT NOT NULL,
      disclosure INTEGER NOT NULL,
      message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      undone_at INTEGER
    );

    CREATE TABLE profile_dismissals (
      text_key TEXT PRIMARY KEY NOT NULL,
      dismissed_at INTEGER NOT NULL
    );

    CREATE TABLE profile_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      paused INTEGER NOT NULL DEFAULT 0,
      disclosed INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO profile_settings (id) VALUES (1);
  `)
}

function migrateProfileCategories(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE profile_entries ADD COLUMN category TEXT
      CHECK (category IS NULL OR category IN ('background', 'preference', 'interest'));
    UPDATE profile_entries SET category = '${DEFAULT_STATED_CATEGORY}' WHERE kind = 'stated';
  `)
}

function newId(): string {
  return randomUUID().replace(/-/gu, '').slice(0, 8)
}

function words(text: string): string[] {
  return text.toLowerCase().match(WORD) ?? []
}

function textKey(text: string): string {
  return words(text).join(' ')
}

function normalizeQuote(text: string): string {
  return text.toLowerCase().replace(/\s+/gu, ' ').trim()
}

function containsRun(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false
  outer: for (let start = 0; start + needle.length <= haystack.length; start += 1) {
    for (let i = 0; i < needle.length; i += 1) {
      if (haystack[start + i] !== needle[i]) continue outer
    }
    return true
  }
  return false
}

function sharesWordRun(text: string, other: string, length: number): boolean {
  const a = words(text)
  const b = words(other)
  if (a.length < length || b.length < length) return false
  const runs = new Set<string>()
  for (let i = 0; i + length <= b.length; i += 1) runs.add(b.slice(i, i + length).join(' '))
  for (let i = 0; i + length <= a.length; i += 1) {
    if (runs.has(a.slice(i, i + length).join(' '))) return true
  }
  return false
}

function excerpt(text: string): string {
  const flat = text.replace(/\s+/gu, ' ').trim()
  return flat.length <= EXCERPT_LENGTH ? flat : `${flat.slice(0, EXCERPT_LENGTH - 1)}…`
}

function validEntryText(text: string): string | undefined {
  const trimmed = text.trim()
  return trimmed.length > 0 && trimmed.length <= PROFILE_ENTRY_MAX_LENGTH ? trimmed : undefined
}

function validDialLink(link: ProfileDialLink): boolean {
  return isDialLevel(link.dial, link.level)
}

function isStale(row: EntryRow, now: number): boolean {
  return now - row.fresh_at > STALE_AFTER_MS[row.kind]
}

function createLearnerProfileStore(db: DatabaseSync): LearnerProfileStore {
  const entryColumns = 'id, kind, text, category, dial, level, merged_into, created_at, fresh_at'

  function entryRow(id: string): EntryRow | undefined {
    return db.prepare(`SELECT ${entryColumns} FROM profile_entries WHERE id = ?`).get(id) as
      | EntryRow
      | undefined
  }

  function liveEntryRow(id: string): EntryRow | undefined {
    const row = entryRow(id)
    return row !== undefined && row.merged_into === null ? row : undefined
  }

  function sourceRows(id: string): EntryRow[] {
    return db
      .prepare(
        `SELECT ${entryColumns} FROM profile_entries WHERE merged_into = ? ORDER BY created_at ASC, id ASC`,
      )
      .all(id) as unknown as EntryRow[]
  }

  function ownEvidence(id: string): EvidenceRow[] {
    return db
      .prepare(
        `SELECT e.message_id, e.attempt_id,
                COALESCE(m.chat_id, p.chat_id) AS chat_id,
                COALESCE(mc.title, pc.title) AS chat_title,
                COALESCE(m.text, p.statement) AS excerpt
         FROM profile_evidence e
         LEFT JOIN messages m ON m.id = e.message_id
         LEFT JOIN chats mc ON mc.id = m.chat_id
         LEFT JOIN practice_attempts a ON a.id = e.attempt_id
         LEFT JOIN practice_problems p ON p.id = a.problem_id
         LEFT JOIN chats pc ON pc.id = p.chat_id
         WHERE e.entry_id = ?
         ORDER BY e.id ASC`,
      )
      .all(id) as unknown as EvidenceRow[]
  }

  function allEvidence(id: string): EvidenceRow[] {
    const seen = new Set<string>()
    const out: EvidenceRow[] = []
    const visit = (entryId: string) => {
      for (const row of ownEvidence(entryId)) {
        const key = row.message_id !== null ? `m${row.message_id}` : `a${row.attempt_id}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push(row)
      }
      for (const source of sourceRows(entryId)) visit(source.id)
    }
    visit(id)
    return out
  }

  function confidenceOf(row: EntryRow): 'tentative' | 'supported' {
    const chats = new Set(allEvidence(row.id).map(({ chat_id }) => chat_id))
    if (chats.size >= 2) return 'supported'
    const sources = sourceRows(row.id)
    if (
      sources.some((source) => source.kind === 'stated' || confidenceOf(source) === 'supported')
    ) {
      return 'supported'
    }
    return 'tentative'
  }

  function purgeUnsupported(): void {
    for (;;) {
      const removed = db
        .prepare(
          `DELETE FROM profile_entries
           WHERE kind = 'observed'
             AND NOT EXISTS (SELECT 1 FROM profile_evidence e WHERE e.entry_id = profile_entries.id)
             AND NOT EXISTS (SELECT 1 FROM profile_entries s WHERE s.merged_into = profile_entries.id)`,
        )
        .run().changes
      if (removed === 0) return
    }
  }

  function liveRows(): EntryRow[] {
    purgeUnsupported()
    return db
      .prepare(
        `SELECT ${entryColumns} FROM profile_entries WHERE merged_into IS NULL
         ORDER BY CASE kind WHEN 'stated' THEN 0 ELSE 1 END, fresh_at DESC, created_at DESC, id ASC`,
      )
      .all() as unknown as EntryRow[]
  }

  function dialLinkOf(row: EntryRow): ProfileDialLink | undefined {
    if (row.dial === null || row.level === null) return undefined
    return { dial: row.dial, level: row.level } as ProfileDialLink
  }

  function toEntry(row: EntryRow, now: number): ProfileEntry {
    const confidence = row.kind === 'observed' ? confidenceOf(row) : undefined
    const state = isStale(row, now)
      ? 'stale'
      : row.kind === 'stated' || confidence === 'supported'
        ? 'active'
        : 'tentative'
    const evidence: ProfileEvidence[] = allEvidence(row.id).map((ev) =>
      ev.attempt_id !== null
        ? {
            kind: 'attempt',
            attemptId: ev.attempt_id,
            chatId: ev.chat_id,
            chatTitle: ev.chat_title,
            excerpt: excerpt(ev.excerpt),
          }
        : {
            kind: 'message',
            chatId: ev.chat_id,
            chatTitle: ev.chat_title,
            excerpt: excerpt(ev.excerpt),
          },
    )
    const sources = sourceRows(row.id)
    const dialLink = dialLinkOf(row)
    return {
      id: row.id,
      kind: row.kind,
      text: row.text,
      state,
      ...(confidence !== undefined ? { confidence } : {}),
      ...(row.kind === 'stated' ? { category: row.category ?? DEFAULT_STATED_CATEGORY } : {}),
      ...(dialLink !== undefined ? { dialLink } : {}),
      evidence,
      ...(sources.length > 0
        ? {
            mergedFrom: sources.map((source) => ({
              id: source.id,
              kind: source.kind,
              text: source.text,
            })),
          }
        : {}),
      createdAt: row.created_at,
      freshAt: row.fresh_at,
    }
  }

  function settings(): { paused: boolean; disclosed: boolean } {
    const row = db.prepare('SELECT paused, disclosed FROM profile_settings WHERE id = 1').get() as
      | { paused: number; disclosed: number }
      | undefined
    return { paused: row?.paused === 1, disclosed: row?.disclosed === 1 }
  }

  function read(): LearnerProfile {
    const now = Date.now()
    const entries = liveRows().map((row) => toEntry(row, now))
    const stated = entries.filter((entry) => entry.kind === 'stated').length
    return {
      paused: settings().paused,
      entries,
      statedCap: PROFILE_STATED_CAP,
      observedCap: PROFILE_OBSERVED_CAP,
      pruneRequired: stated > PROFILE_STATED_CAP,
    }
  }

  function freshEntries(): { row: EntryRow; entry: ProfileEntry }[] {
    const now = Date.now()
    return liveRows()
      .map((row) => ({ row, entry: toEntry(row, now) }))
      .filter(({ entry }) => entry.state !== 'stale')
  }

  function promptEntries(): PromptProfileEntry[] {
    if (settings().paused) return []
    const active = activeEntries()
    const stated = active.filter(({ kind }) => kind === 'stated')
    const observed = active.filter(({ kind }) => kind === 'observed').slice(0, PROFILE_OBSERVED_CAP)
    return [
      ...stated.slice(0, PROFILE_STATED_CAP),
      ...observed,
      ...stated.slice(PROFILE_STATED_CAP),
    ].map(({ id, kind, text }) => ({ id, kind, text }))
  }

  function activeEntries(): ActiveProfileEntry[] {
    return freshEntries()
      .filter(({ entry }) => entry.state === 'active')
      .map(({ entry }) => ({
        id: entry.id,
        kind: entry.kind,
        text: entry.text,
        ...(entry.kind === 'observed' ? { confidence: 'supported' as const } : {}),
        ...(entry.category !== undefined ? { category: entry.category } : {}),
        ...(entry.dialLink !== undefined ? { dialLink: entry.dialLink } : {}),
      }))
  }

  function dialLinks(): ProfileDialLinkEntry[] {
    if (settings().paused) return []
    return activeEntries().flatMap((entry) =>
      entry.kind === 'stated' && entry.dialLink !== undefined
        ? [{ entryId: entry.id, dial: entry.dialLink.dial, level: entry.dialLink.level }]
        : [],
    )
  }

  function insertEntry(
    kind: ProfileEntryKind,
    text: string,
    stated: { category: ProfileStatedCategory; dialLink?: ProfileDialLink } | undefined,
    now: number,
  ): string {
    const id = newId()
    db.prepare(
      `INSERT INTO profile_entries
         (id, kind, text, category, dial, level, merged_into, created_at, fresh_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    ).run(
      id,
      kind,
      text,
      stated?.category ?? null,
      stated?.dialLink?.dial ?? null,
      stated?.dialLink?.level ?? null,
      now,
      now,
    )
    return id
  }

  function enforceObservedCap(keepId: string): void {
    purgeUnsupported()
    const rows = db
      .prepare(
        `SELECT id FROM profile_entries WHERE kind = 'observed' AND merged_into IS NULL AND id <> ?
         ORDER BY created_at ASC, id ASC`,
      )
      .all(keepId) as { id: string }[]
    const excess = rows.length + 1 - PROFILE_OBSERVED_CAP
    for (const { id } of rows.slice(0, Math.max(0, excess))) {
      db.prepare('DELETE FROM profile_entries WHERE id = ?').run(id)
    }
  }

  function create(input: StatedEntryInput): ProfileWriteResult {
    const text = validEntryText(input.text)
    if (text === undefined) return { ok: false, error: 'Entry text is blank or too long.' }
    if (input.dialLink !== undefined && !validDialLink(input.dialLink)) {
      return { ok: false, error: 'Unknown teaching dial level.' }
    }
    const id = insertEntry(
      'stated',
      text,
      {
        category: input.category ?? DEFAULT_STATED_CATEGORY,
        ...(input.dialLink !== undefined ? { dialLink: input.dialLink } : {}),
      },
      Date.now(),
    )
    return { ok: true, entry: toEntry(entryRow(id)!, Date.now()) }
  }

  function update(
    entryId: string,
    input: { text?: string; category?: ProfileStatedCategory; dialLink?: ProfileDialLink | null },
  ): ProfileWriteResult | undefined {
    const row = liveEntryRow(entryId)
    if (row === undefined) return undefined
    const text = input.text === undefined ? row.text : validEntryText(input.text)
    if (text === undefined) return { ok: false, error: 'Entry text is blank or too long.' }
    if (input.category !== undefined && row.kind !== 'stated') {
      return { ok: false, error: 'Only Stated entries have a category.' }
    }
    const category = input.category ?? row.category
    let dial = row.dial
    let level = row.level
    if (input.dialLink !== undefined) {
      if (input.dialLink !== null && row.kind !== 'stated') {
        return { ok: false, error: 'Only Stated entries can set a teaching dial.' }
      }
      if (input.dialLink !== null && !validDialLink(input.dialLink)) {
        return { ok: false, error: 'Unknown teaching dial level.' }
      }
      dial = input.dialLink?.dial ?? null
      level = input.dialLink?.level ?? null
    }
    const now = Date.now()
    db.prepare(
      'UPDATE profile_entries SET text = ?, category = ?, dial = ?, level = ?, fresh_at = ? WHERE id = ?',
    ).run(text, category, dial, level, now, entryId)
    return { ok: true, entry: toEntry(entryRow(entryId)!, now) }
  }

  function reconfirm(entryId: string): ProfileEntry | undefined {
    if (liveEntryRow(entryId) === undefined) return undefined
    const now = Date.now()
    db.prepare('UPDATE profile_entries SET fresh_at = ? WHERE id = ?').run(now, entryId)
    return toEntry(entryRow(entryId)!, now)
  }

  function remove(entryId: string): boolean {
    if (liveEntryRow(entryId) === undefined) return false
    db.prepare('DELETE FROM profile_entries WHERE id = ?').run(entryId)
    return true
  }

  function dismiss(entryId: string): boolean | 'not-observed' {
    const row = liveEntryRow(entryId)
    if (row === undefined) return false
    if (row.kind !== 'observed') return 'not-observed'
    db.prepare(
      'INSERT INTO profile_dismissals (text_key, dismissed_at) VALUES (?, ?) ON CONFLICT (text_key) DO UPDATE SET dismissed_at = excluded.dismissed_at',
    ).run(textKey(row.text), Date.now())
    db.prepare('DELETE FROM profile_entries WHERE id = ?').run(entryId)
    return true
  }

  function markNotesUndone(where: string, value: string): void {
    db.prepare(`UPDATE profile_notes SET undone_at = ? WHERE ${where} AND undone_at IS NULL`).run(
      Date.now(),
      value,
    )
  }

  function toNote(row: NoteRow): ProfileTeachingNote {
    return {
      id: row.id,
      kind: row.kind,
      entryId: row.entry_id,
      entryKind: row.entry_kind,
      text: row.text,
      disclosure: row.disclosure === 1,
      undone: row.undone_at !== null,
    }
  }

  function readNote(noteId: string): ProfileTeachingNote | undefined {
    const row = db.prepare('SELECT * FROM profile_notes WHERE id = ?').get(noteId) as
      | NoteRow
      | undefined
    return row === undefined ? undefined : toNote(row)
  }

  function notesForChat(chatId: string): Map<number, ProfileTeachingNote[]> {
    const rows = db
      .prepare(
        `SELECT n.* FROM profile_notes n JOIN messages m ON m.id = n.message_id
         WHERE m.chat_id = ? ORDER BY n.created_at ASC, n.rowid ASC`,
      )
      .all(chatId) as unknown as NoteRow[]
    const byMessage = new Map<number, ProfileTeachingNote[]>()
    for (const row of rows) {
      byMessage.set(row.message_id!, [...(byMessage.get(row.message_id!) ?? []), toNote(row)])
    }
    return byMessage
  }

  function unmergeRow(entryId: string): boolean {
    const row = liveEntryRow(entryId)
    if (row === undefined || sourceRows(entryId).length === 0) return false
    db.prepare('UPDATE profile_entries SET merged_into = NULL WHERE merged_into = ?').run(entryId)
    db.prepare('DELETE FROM profile_entries WHERE id = ?').run(entryId)
    return true
  }

  function unmerge(entryId: string): boolean {
    if (!unmergeRow(entryId)) return false
    markNotesUndone("kind = 'profile-merge' AND entry_id = ?", entryId)
    return true
  }

  function undoNote(noteId: string): boolean {
    const note = db
      .prepare('SELECT id, kind, entry_id, undone_at FROM profile_notes WHERE id = ?')
      .get(noteId) as
      | {
          id: string
          kind: ProfileTeachingNote['kind']
          entry_id: string
          undone_at: number | null
        }
      | undefined
    if (note === undefined || note.undone_at !== null) return false
    if (note.kind === 'profile-entry') {
      db.prepare('DELETE FROM profile_entries WHERE id = ?').run(note.entry_id)
    } else if (note.kind === 'profile-evidence') {
      db.prepare('DELETE FROM profile_evidence WHERE note_id = ?').run(noteId)
      purgeUnsupported()
    } else {
      unmergeRow(note.entry_id)
    }
    markNotesUndone('id = ?', noteId)
    return true
  }

  function setPaused(paused: boolean): LearnerProfile {
    db.prepare('UPDATE profile_settings SET paused = ? WHERE id = 1').run(paused ? 1 : 0)
    return read()
  }

  function quotedMessageId(chatId: string, userMessageId: number, quote: string): number | null {
    const needle = normalizeQuote(quote)
    if (needle.length < MIN_QUOTE_LENGTH) return null
    const rows = db
      .prepare(
        `SELECT id, text FROM messages WHERE chat_id = ? AND role = 'user' AND id <= ?
         ORDER BY id DESC`,
      )
      .all(chatId, userMessageId) as { id: number; text: string }[]
    return rows.find((row) => normalizeQuote(row.text).includes(needle))?.id ?? null
  }

  function attemptVisible(
    chatId: string,
    attemptId: string,
    visible: readonly string[],
  ): string | null {
    const row = db
      .prepare(
        `SELECT a.response, p.statement, p.chat_id, c.project_id,
                (SELECT project_id FROM chats WHERE id = ?) AS turn_project
         FROM practice_attempts a
         JOIN practice_problems p ON p.id = a.problem_id
         JOIN chats c ON c.id = p.chat_id
         WHERE a.id = ?`,
      )
      .get(chatId, attemptId) as
      | {
          response: string
          statement: string
          chat_id: string
          project_id: string | null
          turn_project: string | null
        }
      | undefined
    if (row === undefined) return null
    const sameScope =
      row.chat_id === chatId || (row.project_id !== null && row.project_id === row.turn_project)
    if (!sameScope && !visible.includes(attemptId)) return null
    return `${row.statement}\n${row.response}`
  }

  function leaksWording(text: string, cited: readonly string[]): boolean {
    const entryWords = words(text)
    const names = [
      ...(db.prepare('SELECT title AS name FROM projects').all() as { name: string }[]),
      ...(db.prepare('SELECT name FROM project_sources').all() as { name: string }[]),
    ]
    if (names.some(({ name }) => containsRun(entryWords, words(name)))) return true
    return cited.some((source) => sharesWordRun(text, source, OVERLAP_WORDS))
  }

  function evidenceTexts(entryId: string): string[] {
    return allEvidence(entryId).map(({ attempt_id, excerpt: text }) => {
      if (attempt_id === null) return text
      const row = db
        .prepare(
          `SELECT a.response, p.statement FROM practice_attempts a
           JOIN practice_problems p ON p.id = a.problem_id WHERE a.id = ?`,
        )
        .get(attempt_id) as { response: string; statement: string } | undefined
      return row === undefined ? text : `${row.statement}\n${row.response}`
    })
  }

  function recordNote(
    noteId: string,
    kind: ProfileTeachingNote['kind'],
    entryId: string,
    context: ProfileNoteContext,
    now: number,
  ): ProfileTeachingNote {
    const disclosure = !settings().disclosed
    if (disclosure) db.prepare('UPDATE profile_settings SET disclosed = 1 WHERE id = 1').run()
    const row = entryRow(entryId)!
    db.prepare(
      `INSERT INTO profile_notes
         (id, kind, entry_id, entry_kind, text, disclosure, message_id, created_at, undone_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    ).run(
      noteId,
      kind,
      entryId,
      row.kind,
      row.text,
      disclosure ? 1 : 0,
      context.assistantMessageId,
      now,
    )
    return readNote(noteId)!
  }

  function addEvidence(
    entryId: string,
    noteId: string | null,
    evidence: { messageIds: number[]; attemptIds: string[] },
    now: number,
  ): void {
    const insert = db.prepare(
      'INSERT INTO profile_evidence (entry_id, note_id, message_id, attempt_id, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    for (const messageId of evidence.messageIds) insert.run(entryId, noteId, messageId, null, now)
    for (const attemptId of evidence.attemptIds) insert.run(entryId, noteId, null, attemptId, now)
  }

  function applyEntryNote(
    note: Extract<ProfileNoteProposal, { kind: 'profile-entry' }>,
    context: ProfileNoteContext,
  ): ProfileTeachingNote | undefined {
    const text = validEntryText(note.text)
    if (text === undefined) return undefined
    const messageIds: number[] = []
    for (const quote of note.quotes) {
      const id = quotedMessageId(context.chatId, context.userMessageId, quote)
      if (id === null) return undefined
      if (!messageIds.includes(id)) messageIds.push(id)
    }
    const attemptTexts: string[] = []
    const attemptIds = [...new Set(note.attemptIds)]
    for (const attemptId of attemptIds) {
      const cited = attemptVisible(context.chatId, attemptId, context.visibleAttemptIds)
      if (cited === null) return undefined
      attemptTexts.push(cited)
    }
    if (note.entryKind === 'stated') {
      if (messageIds.length === 0 || attemptIds.length > 0) return undefined
    } else {
      if (
        messageIds.length + attemptIds.length === 0 ||
        note.dialLink !== undefined ||
        note.category !== undefined
      ) {
        return undefined
      }
    }
    if (note.dialLink !== undefined && !validDialLink(note.dialLink)) return undefined
    const messageTexts = messageIds.map(
      (id) =>
        (db.prepare('SELECT text FROM messages WHERE id = ?').get(id) as { text: string }).text,
    )
    const now = Date.now()
    const evidence = { messageIds, attemptIds }

    const existing =
      note.entryId !== undefined
        ? liveEntryRow(note.entryId)
        : (liveRows().find(
            (row) => row.kind === note.entryKind && textKey(row.text) === textKey(text),
          ) ?? undefined)
    if (
      note.entryId !== undefined &&
      (existing === undefined ||
        existing.kind !== note.entryKind ||
        !context.renderedEntryIds.includes(note.entryId))
    ) {
      return undefined
    }
    if (existing !== undefined) {
      const payload = recordNote(note.id, 'profile-evidence', existing.id, context, now)
      addEvidence(existing.id, payload.id, evidence, now)
      db.prepare('UPDATE profile_entries SET fresh_at = ? WHERE id = ?').run(now, existing.id)
      return payload
    }

    if (note.entryKind === 'observed') {
      const dismissed = db
        .prepare('SELECT 1 FROM profile_dismissals WHERE text_key = ?')
        .get(textKey(text))
      if (dismissed !== undefined) return undefined
    }
    if (leaksWording(text, [...messageTexts, ...attemptTexts])) return undefined

    const entryId = insertEntry(
      note.entryKind,
      text,
      note.entryKind === 'stated'
        ? {
            category: note.category ?? DEFAULT_STATED_CATEGORY,
            ...(note.dialLink !== undefined ? { dialLink: note.dialLink } : {}),
          }
        : undefined,
      now,
    )
    const payload = recordNote(note.id, 'profile-entry', entryId, context, now)
    addEvidence(entryId, payload.id, evidence, now)
    if (note.entryKind === 'observed') enforceObservedCap(entryId)
    return payload
  }

  function applyMergeNote(
    note: Extract<ProfileNoteProposal, { kind: 'profile-merge' }>,
    context: ProfileNoteContext,
  ): ProfileTeachingNote | undefined {
    const text = validEntryText(note.text)
    const [first, second] = note.entryIds
    if (text === undefined || first === second) return undefined
    if (!note.entryIds.every((id) => context.renderedEntryIds.includes(id))) return undefined
    const rows = note.entryIds.map(liveEntryRow)
    if (rows.some((row) => row === undefined)) return undefined
    if (db.prepare('SELECT 1 FROM profile_dismissals WHERE text_key = ?').get(textKey(text))) {
      return undefined
    }
    if (leaksWording(text, note.entryIds.flatMap(evidenceTexts))) return undefined
    const now = Date.now()
    const entryId = insertEntry('observed', text, undefined, now)
    const update = db.prepare('UPDATE profile_entries SET merged_into = ? WHERE id = ?')
    for (const id of note.entryIds) update.run(entryId, id)
    const payload = recordNote(note.id, 'profile-merge', entryId, context, now)
    enforceObservedCap(entryId)
    return payload
  }

  function applyNote(
    note: ProfileNoteProposal,
    context: ProfileNoteContext,
  ): ProfileTeachingNote | undefined {
    if (readNote(note.id) !== undefined) return undefined
    return note.kind === 'profile-entry'
      ? applyEntryNote(note, context)
      : applyMergeNote(note, context)
  }

  return {
    read,
    isPaused: () => settings().paused,
    setPaused,
    activeEntries,
    promptEntries,
    dialLinks,
    create,
    update,
    reconfirm,
    remove,
    dismiss,
    unmerge,
    undoNote,
    readNote,
    notesForChat,
    notesForChatNote: (chatId, noteId) =>
      [...notesForChat(chatId).values()].flat().find((note) => note.id === noteId),
    applyNote,
  }
}

export { createLearnerProfileStore, migrateLearnerProfile, migrateProfileCategories }
export type {
  ActiveProfileEntry,
  LearnerProfileStore,
  ProfileDialLinkEntry,
  ProfileNoteContext,
  ProfileNoteProposal,
  ProfileWriteResult,
  PromptProfileEntry,
  StatedEntryInput,
}
