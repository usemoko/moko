import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import type { PathProposal } from '@moko/agent-contract'

type PathSource = 'learner' | 'tutor'

interface PathDraft {
  path: readonly string[]
  nextStep: string | null
  reason: string
}

interface PathRevisions {
  propose: (projectId: string, draft: PathDraft) => PathProposal | undefined
  pending: (projectId: string) => PathProposal | undefined
  pendingByProject: () => Map<string, PathProposal>
  everProposed: (projectId: string) => boolean
  supersede: (projectId: string) => void
  settle: (projectId: string, proposalId: string, status: 'accepted' | 'dismissed') => boolean
  record: (
    projectId: string,
    path: readonly string[],
    nextStep: string | null,
    source: PathSource,
  ) => void
}

interface ProposalRow {
  id: string
  path: string
  next_step: string | null
  reason: string
  proposed_at: number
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

function createPathRevisions(db: DatabaseSync): PathRevisions {
  const toProposal = (row: ProposalRow): PathProposal => ({
    id: row.id,
    path: JSON.parse(row.path) as string[],
    nextStep: row.next_step,
    reason: row.reason,
    proposedAt: row.proposed_at,
  })

  const pending = (projectId: string): PathProposal | undefined => {
    const row = db
      .prepare(
        `SELECT id, path, next_step, reason, proposed_at FROM project_path_proposals
         WHERE project_id = ? AND status = 'pending'`,
      )
      .get(projectId) as ProposalRow | undefined
    return row === undefined ? undefined : toProposal(row)
  }

  const pendingByProject = (): Map<string, PathProposal> => {
    const rows = db
      .prepare(
        `SELECT project_id, id, path, next_step, reason, proposed_at FROM project_path_proposals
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

  return {
    pending,
    pendingByProject,
    supersede,
    everProposed: (projectId) =>
      db.prepare('SELECT 1 FROM project_path_proposals WHERE project_id = ?').get(projectId) !==
      undefined,
    propose: (projectId, draft) => {
      if (db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) === undefined) {
        return undefined
      }
      const now = Date.now()
      supersede(projectId)
      db.prepare(
        `INSERT INTO project_path_proposals
           (id, project_id, path, next_step, reason, status, proposed_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
      ).run(randomUUID(), projectId, JSON.stringify(draft.path), draft.nextStep, draft.reason, now)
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
    record: (projectId, path, nextStep, source) => {
      db.prepare(
        `INSERT INTO project_path_history (project_id, path, next_step, source, changed_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(projectId, JSON.stringify(path), nextStep, source, Date.now())
    },
  }
}

export { createPathRevisions, migratePathRevisions }
export type { PathDraft, PathRevisions }
