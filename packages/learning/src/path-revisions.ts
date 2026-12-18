import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import type {
  PathChange,
  PathGraph,
  PathHistoryEntry,
  PathProposal,
  PathSource,
} from '@moko/agent-contract'

import type { GraphDraft } from './path-graph.js'

type PathDraft =
  | { path: readonly string[]; nextStep: string | null; reason: string }
  | { graph: GraphDraft; reason: string; briefId?: string }

type StoredPath =
  | { shape: 'steps'; path: readonly string[]; nextStep: string | null }
  | { shape: 'graph'; graph: PathGraph }

type BriefGrounding = 'hosted' | 'registry' | 'none'

interface GraphProposal {
  graph: PathGraph
  changes: PathChange[]
  reason: string
  briefId?: string
}

type ProposalDraft =
  | { path: readonly string[]; nextStep: string | null; reason: string }
  | GraphProposal

interface PathRevisions {
  propose: (
    projectId: string,
    draft: ProposalDraft,
    sourceChatId?: string,
  ) => PathProposal | undefined
  pending: (projectId: string) => PathProposal | undefined
  pendingByProject: () => Map<string, PathProposal>
  everProposed: (projectId: string) => boolean
  supersede: (projectId: string) => void
  settle: (projectId: string, proposalId: string, status: 'accepted' | 'dismissed') => boolean
  record: (projectId: string, path: StoredPath, source: PathSource, briefId?: string) => void
  history: (projectId: string) => PathHistoryEntry[]
  lastSteps: (projectId: string) => { path: string[]; nextStep: string | null } | undefined
  recordBrief: (projectId: string, grounding: BriefGrounding, brief: unknown) => string
  latestBrief: (projectId: string) => StoredBrief | undefined
  briefById: (projectId: string, briefId: string) => StoredBrief | undefined
}

interface StoredBrief {
  id: string
  grounding: BriefGrounding
  brief: unknown
}

interface ProposalRow {
  id: string
  path: string
  next_step: string | null
  graph: string | null
  changes: string | null
  brief_id: string | null
  grounding: BriefGrounding | null
  checked: string | null
  search_cost: string | null
  source_chat_id: string | null
  reason: string
  proposed_at: number
}

interface HistoryRow {
  path: string
  next_step: string | null
  graph: string | null
  brief_id: string | null
  source: PathSource
  changed_at: number
}

function migratePathRevisions(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE project_path_proposals (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      path TEXT NOT NULL,
      next_step TEXT,
      reason TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'dismissed', 'superseded')),
      proposed_at INTEGER NOT NULL,
      settled_at INTEGER
    );
    CREATE INDEX idx_project_path_proposals ON project_path_proposals(project_id, status);
    CREATE TABLE project_path_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      path TEXT NOT NULL,
      next_step TEXT,
      source TEXT NOT NULL CHECK (source IN ('learner', 'tutor')),
      changed_at INTEGER NOT NULL
    );
    CREATE INDEX idx_project_path_history ON project_path_history(project_id, id);
  `)
}

function migrateGraphPaths(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE project_path_briefs (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      grounding TEXT NOT NULL CHECK (grounding IN ('hosted', 'registry', 'none')),
      brief TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX idx_project_path_briefs ON project_path_briefs(project_id, created_at);
    ALTER TABLE projects ADD COLUMN graph TEXT;
    ALTER TABLE project_path_proposals ADD COLUMN graph TEXT;
    ALTER TABLE project_path_proposals ADD COLUMN changes TEXT;
    ALTER TABLE project_path_proposals ADD COLUMN brief_id TEXT
      REFERENCES project_path_briefs(id) ON DELETE SET NULL;
    ALTER TABLE project_path_history ADD COLUMN graph TEXT;
    ALTER TABLE project_path_history ADD COLUMN brief_id TEXT
      REFERENCES project_path_briefs(id) ON DELETE SET NULL;
  `)
}

const PROPOSAL_COLUMNS = `id, path, next_step, graph, changes, brief_id, source_chat_id, reason,
  proposed_at, (SELECT grounding FROM project_path_briefs b WHERE b.id = brief_id) AS grounding,
  (SELECT json_extract(brief, '$.checked') FROM project_path_briefs b WHERE b.id = brief_id)
    AS checked,
  (SELECT json_extract(brief, '$.searchCost') FROM project_path_briefs b WHERE b.id = brief_id)
    AS search_cost`

function checkedSources(column: string | null): { checked?: string[] } {
  if (column === null) return {}
  const parsed = JSON.parse(column) as unknown
  const checked = Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : []
  return checked.length === 0 ? {} : { checked }
}

function searchCost(column: string | null): { searchCost?: { searches: number; usd: number } } {
  if (column === null) return {}
  const parsed = JSON.parse(column) as { searches?: unknown; usd?: unknown }
  return typeof parsed.searches === 'number' &&
    parsed.searches > 0 &&
    typeof parsed.usd === 'number'
    ? { searchCost: { searches: parsed.searches, usd: parsed.usd } }
    : {}
}

function createPathRevisions(db: DatabaseSync): PathRevisions {
  const toProposal = (row: ProposalRow): PathProposal =>
    row.graph === null
      ? {
          id: row.id,
          path: JSON.parse(row.path) as string[],
          nextStep: row.next_step,
          reason: row.reason,
          proposedAt: row.proposed_at,
          ...(row.source_chat_id === null ? {} : { sourceChatId: row.source_chat_id }),
        }
      : {
          id: row.id,
          graph: JSON.parse(row.graph) as PathGraph,
          changes: JSON.parse(row.changes ?? '[]') as PathChange[],
          reason: row.reason,
          proposedAt: row.proposed_at,
          ...(row.source_chat_id === null ? {} : { sourceChatId: row.source_chat_id }),
          ...(row.brief_id === null ? {} : { briefId: row.brief_id }),
          ...(row.grounding === null ? {} : { grounding: row.grounding }),
          ...checkedSources(row.checked),
          ...searchCost(row.search_cost),
        }

  const pending = (projectId: string): PathProposal | undefined => {
    const row = db
      .prepare(
        `SELECT ${PROPOSAL_COLUMNS} FROM project_path_proposals
         WHERE project_id = ? AND status = 'pending'`,
      )
      .get(projectId) as ProposalRow | undefined
    return row === undefined ? undefined : toProposal(row)
  }

  const pendingByProject = (): Map<string, PathProposal> => {
    const rows = db
      .prepare(
        `SELECT project_id, ${PROPOSAL_COLUMNS} FROM project_path_proposals
         WHERE status = 'pending' ORDER BY rowid DESC`,
      )
      .all() as unknown as (ProposalRow & { project_id: string })[]
    return new Map(rows.map((row) => [row.project_id, toProposal(row)]))
  }

  const supersede = (projectId: string): void => {
    db.prepare(
      `UPDATE project_path_proposals SET status = 'superseded', settled_at = ?
       WHERE project_id = ? AND status = 'pending'`,
    ).run(Date.now(), projectId)
  }

  const historyRows = (projectId: string): HistoryRow[] =>
    db
      .prepare(
        `SELECT path, next_step, graph, brief_id, source, changed_at FROM project_path_history
         WHERE project_id = ? ORDER BY id ASC`,
      )
      .all(projectId) as unknown as HistoryRow[]

  return {
    pending,
    pendingByProject,
    supersede,
    everProposed: (projectId) =>
      db.prepare('SELECT 1 FROM project_path_proposals WHERE project_id = ?').get(projectId) !==
      undefined,
    propose: (projectId, draft, sourceChatId) => {
      if (db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) === undefined) {
        return undefined
      }
      const now = Date.now()
      supersede(projectId)
      const graph = 'graph' in draft ? draft : undefined
      db.prepare(
        `INSERT INTO project_path_proposals
           (id, project_id, path, next_step, graph, changes, brief_id, source_chat_id, reason, status, proposed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      ).run(
        randomUUID(),
        projectId,
        JSON.stringify('path' in draft ? draft.path : []),
        'nextStep' in draft ? draft.nextStep : null,
        graph === undefined ? null : JSON.stringify(graph.graph),
        graph === undefined ? null : JSON.stringify(graph.changes),
        graph?.briefId ?? null,
        sourceChatId ?? null,
        draft.reason,
        now,
      )
      return pending(projectId)
    },
    settle: (projectId, proposalId, status) =>
      Number(
        db
          .prepare(
            `UPDATE project_path_proposals SET status = ?, settled_at = ?
             WHERE id = ? AND project_id = ? AND status = 'pending'`,
          )
          .run(status, Date.now(), proposalId, projectId).changes,
      ) > 0,
    record: (projectId, path, source, briefId) => {
      db.prepare(
        `INSERT INTO project_path_history
           (project_id, path, next_step, graph, brief_id, source, changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        projectId,
        JSON.stringify(path.shape === 'steps' ? path.path : []),
        path.shape === 'steps' ? path.nextStep : null,
        path.shape === 'graph' ? JSON.stringify(path.graph) : null,
        briefId ?? null,
        source,
        Date.now(),
      )
    },
    history: (projectId) =>
      historyRows(projectId).map((row) => ({
        source: row.source,
        changedAt: row.changed_at,
        ...(row.brief_id === null ? {} : { briefId: row.brief_id }),
        ...(row.graph === null
          ? {
              shape: 'steps' as const,
              path: JSON.parse(row.path) as string[],
              nextStep: row.next_step,
            }
          : { shape: 'graph' as const, graph: JSON.parse(row.graph) as PathGraph }),
      })),
    lastSteps: (projectId) => {
      const row = historyRows(projectId)
        .filter((entry) => entry.graph === null)
        .at(-1)
      return row === undefined
        ? undefined
        : { path: JSON.parse(row.path) as string[], nextStep: row.next_step }
    },
    recordBrief: (projectId, grounding, brief) => {
      const id = randomUUID()
      db.prepare(
        `INSERT INTO project_path_briefs (id, project_id, grounding, brief, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(id, projectId, grounding, JSON.stringify(brief), Date.now())
      return id
    },
    briefById: (projectId, briefId) => {
      const row = db
        .prepare(
          'SELECT id, grounding, brief FROM project_path_briefs WHERE project_id = ? AND id = ?',
        )
        .get(projectId, briefId) as
        | { id: string; grounding: BriefGrounding; brief: string }
        | undefined
      return row === undefined
        ? undefined
        : { id: row.id, grounding: row.grounding, brief: JSON.parse(row.brief) as unknown }
    },
    latestBrief: (projectId) => {
      const row = db
        .prepare(
          `SELECT b.id, b.grounding, b.brief FROM project_path_history h
           JOIN project_path_briefs b ON b.id = h.brief_id
           WHERE h.project_id = ? ORDER BY h.id DESC LIMIT 1`,
        )
        .get(projectId) as { id: string; grounding: BriefGrounding; brief: string } | undefined
      return row === undefined
        ? undefined
        : { id: row.id, grounding: row.grounding, brief: JSON.parse(row.brief) as unknown }
    },
  }
}

export { createPathRevisions, migrateGraphPaths, migratePathRevisions }
export type { BriefGrounding, PathDraft, PathRevisions, StoredBrief, StoredPath }
