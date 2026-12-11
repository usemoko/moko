import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import type { CodeLanguage, CodeNote, CodeVersion, MessageAttachment } from '@moko/agent-contract'
import { CODE_LANGUAGES, CODE_NOTE_KINDS } from '@moko/agent-contract/code-notes'

type CodeAttachment = Extract<MessageAttachment, { kind: 'code' }>
type CodeNoteDraft = Omit<CodeNote, 'id'>

interface CodeVersions {
  reserve: (chatId: string) => { codeVersionId: string; version: number }
  latest: (chatId: string) => CodeVersion | undefined
  read: (chatId: string, codeVersionId: string) => CodeVersion | undefined
  record: (chatId: string, messageId: number, attachment: CodeAttachment) => void
  addNotes: (codeVersionId: string, notes: readonly CodeNoteDraft[]) => CodeNote[]
  dismissNotes: (chatId: string, noteIds: readonly string[]) => void
}

interface VersionRow {
  id: string
  chat_id: string
  version: number
  name: string
  language: CodeLanguage
  text: string
  created_at: number
}

interface NoteRow {
  id: string
  kind: CodeNote['kind']
  from_line: number
  to_line: number
  anchor_text: string
  nudge: string
  why: string | null
  ref: string | null
  dismissed_at: number | null
}

function sqlList(values: readonly string[]): string {
  return values.map((value) => `'${value}'`).join(', ')
}

function migrateCodeVersions(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE code_versions (
      id TEXT PRIMARY KEY NOT NULL,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      name TEXT NOT NULL,
      language TEXT NOT NULL CHECK (language IN (${sqlList(CODE_LANGUAGES)})),
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (chat_id, version)
    );
    CREATE TABLE code_notes (
      id TEXT PRIMARY KEY NOT NULL,
      code_version_id TEXT NOT NULL REFERENCES code_versions(id) ON DELETE CASCADE,
      ordinal INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN (${sqlList(CODE_NOTE_KINDS)})),
      from_line INTEGER NOT NULL,
      to_line INTEGER NOT NULL,
      anchor_text TEXT NOT NULL,
      nudge TEXT NOT NULL,
      why TEXT,
      ref TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX idx_code_notes_version ON code_notes(code_version_id, ordinal);
  `)
}

function migrateCodeNoteDismissals(db: DatabaseSync): void {
  db.exec('ALTER TABLE code_notes ADD COLUMN dismissed_at INTEGER')
}

function toNote(row: NoteRow): CodeNote {
  return {
    id: row.id,
    kind: row.kind,
    fromLine: row.from_line,
    toLine: row.to_line,
    anchorText: row.anchor_text,
    nudge: row.nudge,
    ...(row.why !== null ? { why: row.why } : {}),
    ...(row.ref !== null ? { ref: JSON.parse(row.ref) as NonNullable<CodeNote['ref']> } : {}),
    ...(row.dismissed_at !== null ? { dismissed: true as const } : {}),
  }
}

function createCodeVersions(db: DatabaseSync): CodeVersions {
  const toVersion = (row: VersionRow | undefined): CodeVersion | undefined => {
    if (row === undefined) return undefined
    const notes = db
      .prepare(
        `SELECT id, kind, from_line, to_line, anchor_text, nudge, why, ref, dismissed_at FROM code_notes
         WHERE code_version_id = ? ORDER BY ordinal`,
      )
      .all(row.id) as unknown as NoteRow[]
    return {
      id: row.id,
      chatId: row.chat_id,
      version: row.version,
      name: row.name,
      language: row.language,
      text: row.text,
      createdAt: row.created_at,
      notes: notes.map(toNote),
    }
  }
  const columns = 'id, chat_id, version, name, language, text, created_at'

  return {
    reserve: (chatId) => {
      const row = db
        .prepare('SELECT MAX(version) AS latest FROM code_versions WHERE chat_id = ?')
        .get(chatId) as { latest: number | null }
      return { codeVersionId: randomUUID(), version: (row.latest ?? 0) + 1 }
    },
    latest: (chatId) =>
      toVersion(
        db
          .prepare(
            `SELECT ${columns} FROM code_versions WHERE chat_id = ? ORDER BY version DESC LIMIT 1`,
          )
          .get(chatId) as VersionRow | undefined,
      ),
    read: (chatId, codeVersionId) =>
      toVersion(
        db
          .prepare(`SELECT ${columns} FROM code_versions WHERE id = ? AND chat_id = ?`)
          .get(codeVersionId, chatId) as VersionRow | undefined,
      ),
    record: (chatId, messageId, attachment) => {
      db.prepare(
        `INSERT INTO code_versions
           (id, chat_id, message_id, version, name, language, text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        attachment.codeVersionId,
        chatId,
        messageId,
        attachment.version,
        attachment.name,
        attachment.language,
        attachment.text,
        Date.now(),
      )
    },
    addNotes: (codeVersionId, drafts) => {
      const insert = db.prepare(
        `INSERT INTO code_notes
           (id, code_version_id, ordinal, kind, from_line, to_line, anchor_text, nudge, why, ref, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const now = Date.now()
      return drafts.map((draft, ordinal) => {
        const note: CodeNote = { id: randomUUID(), ...draft }
        insert.run(
          note.id,
          codeVersionId,
          ordinal,
          note.kind,
          note.fromLine,
          note.toLine,
          note.anchorText,
          note.nudge,
          note.why ?? null,
          note.ref !== undefined ? JSON.stringify(note.ref) : null,
          now,
        )
        return note
      })
    },
    dismissNotes: (chatId, noteIds) => {
      const dismiss = db.prepare(
        `UPDATE code_notes SET dismissed_at = ?
         WHERE id = ? AND dismissed_at IS NULL
           AND code_version_id IN (SELECT id FROM code_versions WHERE chat_id = ?)`,
      )
      const now = Date.now()
      for (const id of noteIds) dismiss.run(now, id, chatId)
    },
  }
}

export { createCodeVersions, migrateCodeNoteDismissals, migrateCodeVersions }
export type { CodeAttachment, CodeNoteDraft, CodeVersions }
