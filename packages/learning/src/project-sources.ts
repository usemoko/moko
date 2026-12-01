/**
 * Project sources store (#94, #95, #98): passages in learning SQLite by project +
 * order. Text/file import is client-side text; PDF/url imports use
 * {@link ProjectSources.createImported} after sidecar extraction/fetch.
 *
 * Wire via {@link createProjectSources} on the shared db; call
 * {@link migrateProjectSources} (v4) then {@link migrateProjectSourceImports}
 * (v5) from the learning schema ladder.
 *
 * Passages: blank-line paragraphs (CRLF / whitespace-only lines count);
 * separators stay on the preceding passage so join('') restores the original.
 * PDF imports supply explicit per-page passages instead.
 *
 * Learner detail omits passages cited on unfinished (active/left) problems via
 * practice_solution_passages and sets passagesWithheld. Internal passage ids
 * stay off the wire. Replace/refresh reuses exact text(+page) row ids so a
 * no-op rewrite cannot unmask a withheld answer.
 */
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import type {
  ProjectSourceCreateBody,
  ProjectSourceDetail,
  ProjectSourceKind,
  ProjectSourceMetadata,
  ProjectSourcePassage,
  ProjectSourcePatchBody,
} from '@moko/agent-contract/project-sources'

interface SourceRow {
  id: string
  project_id: string
  name: string
  kind: ProjectSourceKind
  origin_url: string | null
  fetched_at: number | null
  unreadable_pages: string | null
}

interface PassageRow {
  id: number
  text: string
  page: number | null
}

/** One grounded passage across a Project, ordered for retrieval. */
type StoredSourcePassage = ProjectSourcePassage & {
  /** Stable row id (stringified); internal grounding / solution refs only. */
  id: string
  sourceId: string
  sourceName: string
}

/** Validated PDF/url import payload (extraction/fetch already done). */
type ImportedSourceInput =
  | {
      kind: 'pdf'
      name: string
      passages: ProjectSourcePassage[]
      unreadablePages?: number[]
    }
  | {
      kind: 'url'
      name: string
      text: string
      originUrl: string
      fetchedAt: number
    }

/** URL refresh payload: replace stored text + fetch timestamp; keep row name. */
type RefreshUrlInput = {
  text: string
  fetchedAt: number
}

/** Project-scoped sources API bound to one learning database. */
interface ProjectSources {
  list(projectId: string): ProjectSourceMetadata[] | undefined
  read(projectId: string, sourceId: string): ProjectSourceDetail | undefined
  create(projectId: string, body: ProjectSourceCreateBody): ProjectSourceDetail | undefined
  createImported(projectId: string, input: ImportedSourceInput): ProjectSourceDetail | undefined
  /**
   * Replace an existing source's kind/name/passages/metadata in place (same id).
   * Used for PDF replace via create+replaceSourceId and partial confirm.
   */
  replaceImported(
    projectId: string,
    sourceId: string,
    input: ImportedSourceInput,
  ): ProjectSourceDetail | undefined
  refreshUrl(
    projectId: string,
    sourceId: string,
    input: RefreshUrlInput,
  ): ProjectSourceDetail | undefined
  /** Deterministic source then passage order; physical delete cascades. */
  passages(projectId: string): StoredSourcePassage[] | undefined
  update(
    projectId: string,
    sourceId: string,
    body: ProjectSourcePatchBody,
  ): ProjectSourceDetail | undefined
  remove(projectId: string, sourceId: string): boolean
}

/**
 * Creates project_sources + project_source_passages with PDF/url/page/origin
 * columns. Fresh installs get the full shape at v4; {@link migrateProjectSourceImports}
 * upgrades older v4 rows that only had text/file.
 */
function migrateProjectSources(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE project_sources (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('text', 'file', 'pdf', 'url')),
      created_at INTEGER NOT NULL,
      origin_url TEXT,
      fetched_at INTEGER,
      unreadable_pages TEXT
    );
    CREATE INDEX idx_project_sources_project ON project_sources(project_id, created_at, id);

    CREATE TABLE project_source_passages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id TEXT NOT NULL REFERENCES project_sources(id) ON DELETE CASCADE,
      ord INTEGER NOT NULL,
      text TEXT NOT NULL,
      page INTEGER
    );
    CREATE INDEX idx_project_source_passages_source
      ON project_source_passages(source_id, ord, id);
  `)
}

/**
 * v5: PDF/url kinds, origin/fetch metadata, per-page passages, coverage.
 * No-op when the full shape is already present (fresh v4+). Copies every
 * legacy text/file row without dropping learner data.
 */
function migrateProjectSourceImports(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(project_sources)').all() as { name: string }[]
  if (columns.some((column) => column.name === 'origin_url')) {
    return
  }
  db.exec(`
    CREATE TABLE project_sources_v5 (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('text', 'file', 'pdf', 'url')),
      created_at INTEGER NOT NULL,
      origin_url TEXT,
      fetched_at INTEGER,
      unreadable_pages TEXT
    );
    INSERT INTO project_sources_v5 (id, project_id, name, kind, created_at, origin_url, fetched_at, unreadable_pages)
      SELECT id, project_id, name, kind, created_at, NULL, NULL, NULL
      FROM project_sources;
    DROP TABLE project_sources;
    ALTER TABLE project_sources_v5 RENAME TO project_sources;
    CREATE INDEX idx_project_sources_project ON project_sources(project_id, created_at, id);

    CREATE TABLE project_source_passages_v5 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id TEXT NOT NULL REFERENCES project_sources(id) ON DELETE CASCADE,
      ord INTEGER NOT NULL,
      text TEXT NOT NULL,
      page INTEGER
    );
    INSERT INTO project_source_passages_v5 (id, source_id, ord, text, page)
      SELECT id, source_id, ord, text, NULL
      FROM project_source_passages;
    DROP TABLE project_source_passages;
    ALTER TABLE project_source_passages_v5 RENAME TO project_source_passages;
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

function parseUnreadablePages(raw: string | null): number[] | undefined {
  if (raw === null || raw.length === 0) return undefined
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return undefined
    const pages = parsed.filter(
      (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1,
    )
    return pages.length > 0 ? pages : undefined
  } catch {
    return undefined
  }
}

function encodeUnreadablePages(pages: number[] | undefined): string | null {
  if (pages === undefined || pages.length === 0) return null
  return JSON.stringify(pages)
}

function createProjectSources(db: DatabaseSync): ProjectSources {
  const projectExists = (projectId: string): boolean =>
    db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) !== undefined

  const readPassageRows = (sourceId: string): PassageRow[] => {
    const rows = db
      .prepare(
        `SELECT id, text, page FROM project_source_passages
         WHERE source_id = ?
         ORDER BY ord ASC, id ASC`,
      )
      .all(sourceId) as unknown as PassageRow[]
    return rows
  }

  const toWirePassages = (rows: PassageRow[]): { text: string; page?: number }[] =>
    rows.map((row) =>
      row.page === null || row.page === undefined
        ? { text: row.text }
        : { text: row.text, page: row.page },
    )

  /**
   * Replace passages for a source, reclaiming prior row ids when text(+page)
   * still matches so withheld solution refs stay attached on no-op rewrites.
   */
  const rewritePassages = (sourceId: string, passages: { text: string; page?: number }[]): void => {
    const previous = readPassageRows(sourceId)
    const pool = new Map<string, number[]>()
    for (const row of previous) {
      const key =
        row.page === null || row.page === undefined ? `\0${row.text}` : `${row.page}\0${row.text}`
      const list = pool.get(key)
      if (list === undefined) pool.set(key, [row.id])
      else list.push(row.id)
    }
    db.prepare('DELETE FROM project_source_passages WHERE source_id = ?').run(sourceId)
    const insertWithId = db.prepare(
      'INSERT INTO project_source_passages (id, source_id, ord, text, page) VALUES (?, ?, ?, ?, ?)',
    )
    const insertNew = db.prepare(
      'INSERT INTO project_source_passages (source_id, ord, text, page) VALUES (?, ?, ?, ?)',
    )
    for (const [ord, passage] of passages.entries()) {
      const page = passage.page ?? null
      const key = page === null ? `\0${passage.text}` : `${page}\0${passage.text}`
      const ids = pool.get(key)
      const reused = ids?.shift()
      if (reused !== undefined) {
        insertWithId.run(reused, sourceId, ord, passage.text, page)
      } else {
        insertNew.run(sourceId, ord, passage.text, page)
      }
    }
  }

  const readSourceRow = (projectId: string, sourceId: string): SourceRow | undefined =>
    db
      .prepare(
        `SELECT id, project_id, name, kind, origin_url, fetched_at, unreadable_pages
         FROM project_sources
         WHERE id = ? AND project_id = ?`,
      )
      .get(sourceId, projectId) as SourceRow | undefined

  const metadataFromRow = (row: SourceRow): ProjectSourceMetadata => {
    const meta: ProjectSourceMetadata = {
      id: row.id,
      name: row.name,
      kind: row.kind,
    }
    if (row.origin_url !== null) meta.originUrl = row.origin_url
    if (row.fetched_at !== null) meta.fetchedAt = row.fetched_at
    const unreadable = parseUnreadablePages(row.unreadable_pages)
    if (unreadable !== undefined) meta.unreadablePages = unreadable
    return meta
  }

  /** Passage ids withheld while any Project problem is active or left. */
  const withheldPassageIds = (projectId: string): Set<string> => {
    const rows = db
      .prepare(
        `SELECT DISTINCT sp.passage_id AS passage_id
         FROM practice_solution_passages sp
         INNER JOIN practice_problems p ON p.id = sp.problem_id
         INNER JOIN chats c ON c.id = p.chat_id
         WHERE c.project_id = ? AND p.status IN ('active', 'left')`,
      )
      .all(projectId) as { passage_id: string }[]
    return new Set(rows.map((row) => row.passage_id))
  }

  const detailFromRow = (row: SourceRow): ProjectSourceDetail => {
    const withheld = withheldPassageIds(row.project_id)
    const rows = readPassageRows(row.id)
    const visible = rows.filter((passage) => !withheld.has(String(passage.id)))
    const source: ProjectSourceDetail['source'] = {
      ...metadataFromRow(row),
      passages: toWirePassages(visible),
    }
    if (visible.length < rows.length) {
      source.passagesWithheld = true
    }
    return { source }
  }

  const insertTextPassages = (sourceId: string, text: string): void => {
    const chunks = splitSourceText(text)
    const stmt = db.prepare(
      'INSERT INTO project_source_passages (source_id, ord, text, page) VALUES (?, ?, ?, NULL)',
    )
    for (const [ord, passage] of chunks.entries()) {
      stmt.run(sourceId, ord, passage)
    }
  }

  const insertExplicitPassages = (
    sourceId: string,
    passages: { text: string; page?: number }[],
  ): void => {
    const stmt = db.prepare(
      'INSERT INTO project_source_passages (source_id, ord, text, page) VALUES (?, ?, ?, ?)',
    )
    for (const [ord, passage] of passages.entries()) {
      stmt.run(sourceId, ord, passage.text, passage.page ?? null)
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
          `SELECT id, project_id, name, kind, origin_url, fetched_at, unreadable_pages
           FROM project_sources
           WHERE project_id = ?
           ORDER BY created_at ASC, id ASC`,
        )
        .all(projectId) as unknown as SourceRow[]
      return rows.map(metadataFromRow)
    },

    read(projectId, sourceId) {
      const row = readSourceRow(projectId, sourceId)
      if (row === undefined) return undefined
      return detailFromRow(row)
    },

    create(projectId, body) {
      if (!projectExists(projectId)) return undefined
      if (body.kind === 'pdf' || body.kind === 'url') {
        // PDF/url go through createImported after sidecar extraction/fetch.
        return undefined
      }
      const id = randomUUID()
      const createdAt = Date.now()
      runTransaction(() => {
        db.prepare(
          `INSERT INTO project_sources
             (id, project_id, name, kind, created_at, origin_url, fetched_at, unreadable_pages)
           VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL)`,
        ).run(id, projectId, body.name, body.kind, createdAt)
        insertTextPassages(id, body.text)
      })
      return detailFromRow({
        id,
        project_id: projectId,
        name: body.name,
        kind: body.kind,
        origin_url: null,
        fetched_at: null,
        unreadable_pages: null,
      })
    },

    createImported(projectId, input) {
      if (!projectExists(projectId)) return undefined
      if (input.kind === 'pdf' && input.passages.length === 0) return undefined
      if (input.kind === 'url' && input.text.trim().length === 0) return undefined
      const id = randomUUID()
      const createdAt = Date.now()
      const originUrl = input.kind === 'url' ? input.originUrl : null
      const fetchedAt = input.kind === 'url' ? input.fetchedAt : null
      const unreadable = input.kind === 'pdf' ? encodeUnreadablePages(input.unreadablePages) : null
      runTransaction(() => {
        db.prepare(
          `INSERT INTO project_sources
             (id, project_id, name, kind, created_at, origin_url, fetched_at, unreadable_pages)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, projectId, input.name, input.kind, createdAt, originUrl, fetchedAt, unreadable)
        if (input.kind === 'pdf') {
          insertExplicitPassages(id, input.passages)
        } else {
          insertTextPassages(id, input.text)
        }
      })
      return detailFromRow({
        id,
        project_id: projectId,
        name: input.name,
        kind: input.kind,
        origin_url: originUrl,
        fetched_at: fetchedAt,
        unreadable_pages: unreadable,
      })
    },

    replaceImported(projectId, sourceId, input) {
      const row = readSourceRow(projectId, sourceId)
      if (row === undefined) return undefined
      if (input.kind === 'pdf' && input.passages.length === 0) return undefined
      if (input.kind === 'url' && input.text.trim().length === 0) return undefined
      const originUrl = input.kind === 'url' ? input.originUrl : null
      const fetchedAt = input.kind === 'url' ? input.fetchedAt : null
      const unreadable = input.kind === 'pdf' ? encodeUnreadablePages(input.unreadablePages) : null
      runTransaction(() => {
        db.prepare(
          `UPDATE project_sources
           SET name = ?, kind = ?, origin_url = ?, fetched_at = ?, unreadable_pages = ?
           WHERE id = ? AND project_id = ?`,
        ).run(input.name, input.kind, originUrl, fetchedAt, unreadable, sourceId, projectId)
        if (input.kind === 'pdf') {
          rewritePassages(sourceId, input.passages)
        } else {
          rewritePassages(
            sourceId,
            splitSourceText(input.text).map((text) => ({ text })),
          )
        }
      })
      const updated = readSourceRow(projectId, sourceId)
      if (updated === undefined) return undefined
      return detailFromRow(updated)
    },

    refreshUrl(projectId, sourceId, input) {
      const row = readSourceRow(projectId, sourceId)
      if (row === undefined || row.kind !== 'url') return undefined
      runTransaction(() => {
        db.prepare(
          `UPDATE project_sources
           SET fetched_at = ?, unreadable_pages = NULL
           WHERE id = ? AND project_id = ?`,
        ).run(input.fetchedAt, sourceId, projectId)
        rewritePassages(
          sourceId,
          splitSourceText(input.text).map((text) => ({ text })),
        )
      })
      const updated = readSourceRow(projectId, sourceId)
      if (updated === undefined) return undefined
      return detailFromRow(updated)
    },

    passages(projectId) {
      if (!projectExists(projectId)) return undefined
      const rows = db
        .prepare(
          `SELECT s.id AS source_id, s.name AS source_name, p.id AS passage_id,
                  p.text AS text, p.page AS page
           FROM project_sources s
           INNER JOIN project_source_passages p ON p.source_id = s.id
           WHERE s.project_id = ?
           ORDER BY s.created_at ASC, s.id ASC, p.ord ASC, p.id ASC`,
        )
        .all(projectId) as unknown as {
        source_id: string
        source_name: string
        passage_id: number
        text: string
        page: number | null
      }[]
      return rows.map((row) => {
        const passage: StoredSourcePassage = {
          id: String(row.passage_id),
          sourceId: row.source_id,
          sourceName: row.source_name,
          text: row.text,
        }
        if (row.page !== null && row.page !== undefined) passage.page = row.page
        return passage
      })
    },

    update(projectId, sourceId, body) {
      const row = readSourceRow(projectId, sourceId)
      if (row === undefined) return undefined

      runTransaction(() => {
        if ('text' in body) {
          db.prepare(
            `UPDATE project_sources
             SET name = ?, kind = ?, origin_url = NULL, fetched_at = NULL, unreadable_pages = NULL
             WHERE id = ? AND project_id = ?`,
          ).run(body.name, body.kind, sourceId, projectId)
          rewritePassages(
            sourceId,
            splitSourceText(body.text).map((text) => ({ text })),
          )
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

export { createProjectSources, migrateProjectSourceImports, migrateProjectSources }
export type { ImportedSourceInput, ProjectSources, RefreshUrlInput, StoredSourcePassage }
