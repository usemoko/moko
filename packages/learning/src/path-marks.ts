import type { DatabaseSync } from 'node:sqlite'

import type { MarkAction, MarkTargetKind } from '@moko/agent-contract'

interface PathMarks {
  record: (
    projectId: string,
    targetKind: MarkTargetKind,
    targetId: string,
    action: MarkAction,
  ) => void
  marked: (projectId: string) => Set<string>
}

function migratePathMarks(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE project_path_marks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      target_id TEXT NOT NULL,
      target_kind TEXT NOT NULL CHECK (target_kind IN ('milestone', 'step')),
      action TEXT NOT NULL CHECK (action IN ('mark', 'unmark')),
      created_at INTEGER NOT NULL
    );
    CREATE INDEX idx_project_path_marks ON project_path_marks(project_id, target_id, id);
  `)
}

function createPathMarks(db: DatabaseSync): PathMarks {
  return {
    record: (projectId, targetKind, targetId, action) => {
      db.prepare(
        `INSERT INTO project_path_marks (project_id, target_id, target_kind, action, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(projectId, targetId, targetKind, action, Date.now())
    },
    marked: (projectId) => {
      const rows = db
        .prepare(
          `SELECT m.target_kind, m.target_id FROM project_path_marks m
           WHERE m.project_id = ? AND m.action = 'mark' AND m.id = (
             SELECT MAX(l.id) FROM project_path_marks l
             WHERE l.project_id = m.project_id AND l.target_kind = m.target_kind
               AND l.target_id = m.target_id)`,
        )
        .all(projectId) as { target_kind: MarkTargetKind; target_id: string }[]
      return new Set(rows.map((row) => `${row.target_kind}:${row.target_id}`))
    },
  }
}

export { createPathMarks, migratePathMarks }
export type { PathMarks }
