/**
 * Project sources store (#94): passages in learning SQLite by project + order.
 * Import is client-side text only; no filesystem paths retained.
 *
 * Wire via {@link createProjectSources} on the shared db; call
 * {@link migrateProjectSources} from the learning schema ladder.
 *
 * Passages: blank-line paragraphs (CRLF / whitespace-only lines count);
 * separators stay on the preceding passage so join('') restores the original.
 */
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import type {
  ProjectSourceCreateBody,
  ProjectSourceDetail,
  ProjectSourceMetadata,
  ProjectSourcePatchBody,
} from '@moko/agent-contract/project-sources'

interface SourceRow {
  id: string
  project_id: string
  name: string
  kind: 'text' | 'file'
}

/** Project-scoped sources API bound to one learning database. */
interface ProjectSources {
  list(projectId: string): ProjectSourceMetadata[] | undefined
  read(projectId: string, sourceId: string): ProjectSourceDetail | undefined
  create(projectId: string, body: ProjectSourceCreateBody): ProjectSourceDetail | undefined
  update(
    projectId: string,
    sourceId: string,
    body: ProjectSourcePatchBody,
  ): ProjectSourceDetail | undefined
  remove(projectId: string, sourceId: string): boolean
}

/**
 * Creates project_sources + project_source_passages. Run once from the
 * learning user_version ladder (sibling store owner).
 */
function migrateProjectSources(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE project_sources (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('text', 'file')),
      created_at INTEGER NOT NULL
    );
    CREATE INDEX idx_project_sources_project ON project_sources(project_id, created_at, id);

    CREATE TABLE project_source_passages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id TEXT NOT NULL REFERENCES project_sources(id) ON DELETE CASCADE,
      ord INTEGER NOT NULL,
      text TEXT NOT NULL
    );
    CREATE INDEX idx_project_source_passages_source
      ON project_source_passages(source_id, ord, id);
  `)
}

/**
 * Split source text on paragraph breaks: one or more blank lines (empty or
 * whitespace-only, `\n` / `\r\n` / `\r`). Break bytes stay on the preceding
 * passage so `passages.join('') === text`. No line-level fallback — adjacent
 * non-blank lines stay one passage (Markdown body).
 */
function splitSourceText(text: string): string[] {
  if (text.length === 0) return [text]

  const lines: string[] = []
  let i = 0
  while (i < text.length) {
    let j = i
    while (j < text.length && text[j] !== '\n' && text[j] !== '\r') j++
    if (j < text.length) {
      j += text[j] === '\r' && text[j + 1] === '\n' ? 2 : 1
    }
    lines.push(text.slice(i, j))
    i = j
  }

  const isBlankLine = (line: string): boolean => {
    const end = line.endsWith('\r\n') ? 2 : line.endsWith('\n') || line.endsWith('\r') ? 1 : 0
    return line.slice(0, line.length - end).trim().length === 0
  }

  const passages: string[] = []
  let buf = ''
  let idx = 0
  while (idx < lines.length) {
    const line = lines[idx]!
    if (!isBlankLine(line)) {
      buf += line
      idx++
      continue
    }
    if (buf.length === 0) {
      // Leading blank lines attach to the first content passage.
      buf += line
      idx++
      continue
    }
    while (idx < lines.length && isBlankLine(lines[idx]!)) {
      buf += lines[idx]!
      idx++
    }
    passages.push(buf)
    buf = ''
  }
  if (buf.length > 0 || passages.length === 0) passages.push(buf)
  return passages
}

function createProjectSources(db: DatabaseSync): ProjectSources {
  const projectExists = (projectId: string): boolean =>
    db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) !== undefined

  const readPassages = (sourceId: string): { text: string }[] => {
    const rows = db
      .prepare(
        `SELECT text FROM project_source_passages
         WHERE source_id = ?
         ORDER BY ord ASC, id ASC`,
      )
      .all(sourceId) as unknown as { text: string }[]
    return rows.map((row) => ({ text: row.text }))
  }

  const readSourceRow = (projectId: string, sourceId: string): SourceRow | undefined =>
    db
      .prepare(
        `SELECT id, project_id, name, kind FROM project_sources
         WHERE id = ? AND project_id = ?`,
      )
      .get(sourceId, projectId) as SourceRow | undefined

  const detailFromRow = (row: SourceRow): ProjectSourceDetail => ({
    source: {
      id: row.id,
      name: row.name,
      kind: row.kind,
      passages: readPassages(row.id),
    },
  })

  const insertPassages = (sourceId: string, text: string): void => {
    const chunks = splitSourceText(text)
    const stmt = db.prepare(
      'INSERT INTO project_source_passages (source_id, ord, text) VALUES (?, ?, ?)',
    )
    for (const [ord, passage] of chunks.entries()) {
      stmt.run(sourceId, ord, passage)
    }
  }

  const runTransaction = (work: () => void): void => {
    db.exec('BEGIN IMMEDIATE')
    try {
      work()
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  return {
    list(projectId) {
      if (!projectExists(projectId)) return undefined
      const rows = db
        .prepare(
          `SELECT id, name, kind FROM project_sources
           WHERE project_id = ?
           ORDER BY created_at ASC, id ASC`,
        )
        .all(projectId) as unknown as Pick<SourceRow, 'id' | 'name' | 'kind'>[]
      return rows.map((row) => ({ id: row.id, name: row.name, kind: row.kind }))
    },

    read(projectId, sourceId) {
      const row = readSourceRow(projectId, sourceId)
      if (row === undefined) return undefined
      return detailFromRow(row)
    },

    create(projectId, body) {
      if (!projectExists(projectId)) return undefined
      const id = randomUUID()
      const createdAt = Date.now()
      runTransaction(() => {
        db.prepare(
          `INSERT INTO project_sources (id, project_id, name, kind, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(id, projectId, body.name, body.kind, createdAt)
        insertPassages(id, body.text)
      })
      return detailFromRow({
        id,
        project_id: projectId,
        name: body.name,
        kind: body.kind,
      })
    },

    update(projectId, sourceId, body) {
      const row = readSourceRow(projectId, sourceId)
      if (row === undefined) return undefined

      runTransaction(() => {
        if ('text' in body) {
          db.prepare(
            `UPDATE project_sources SET name = ?, kind = ? WHERE id = ? AND project_id = ?`,
          ).run(body.name, body.kind, sourceId, projectId)
          db.prepare('DELETE FROM project_source_passages WHERE source_id = ?').run(sourceId)
          insertPassages(sourceId, body.text)
        } else {
          db.prepare(`UPDATE project_sources SET name = ? WHERE id = ? AND project_id = ?`).run(
            body.name,
            sourceId,
            projectId,
          )
        }
      })

      const updated = readSourceRow(projectId, sourceId)
      if (updated === undefined) return undefined
      return detailFromRow(updated)
    },

    remove(projectId, sourceId) {
      // CASCADE drops passages; does not touch chats or feedback.
      return (
        db
          .prepare('DELETE FROM project_sources WHERE id = ? AND project_id = ?')
          .run(sourceId, projectId).changes > 0
      )
    },
  }
}
export { createProjectSources, migrateProjectSources }
export type { ProjectSources }
