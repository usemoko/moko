import type { DatabaseSync } from 'node:sqlite'

import type { DetailingError } from '@moko/agent-contract'

const INTERRUPTED = 'Moko closed before they were ready'

interface DetailingState {
  detailing?: string
  error?: DetailingError
}

interface PathDetailing {
  read: (projectId: string) => DetailingState
  setDetailing: (projectId: string, milestoneId: string | undefined) => void
  setError: (projectId: string, error: DetailingError | undefined) => void
  interruptAll: () => void
}

interface DetailingRow {
  milestone_id: string | null
  error_milestone_id: string | null
  error_message: string | null
}

function migratePathDetailing(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE project_path_detailing (
      project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      milestone_id TEXT,
      error_milestone_id TEXT,
      error_message TEXT
    );
  `)
}

function createPathDetailing(db: DatabaseSync): PathDetailing {
  const ensure = (projectId: string) =>
    db
      .prepare('INSERT OR IGNORE INTO project_path_detailing (project_id) VALUES (?)')
      .run(projectId)
  const prune = () =>
    db.exec(
      'DELETE FROM project_path_detailing WHERE milestone_id IS NULL AND error_milestone_id IS NULL',
    )
  return {
    read: (projectId) => {
      const row = db
        .prepare(
          `SELECT milestone_id, error_milestone_id, error_message
           FROM project_path_detailing WHERE project_id = ?`,
        )
        .get(projectId) as DetailingRow | undefined
      if (row === undefined) return {}
      return {
        ...(row.milestone_id === null ? {} : { detailing: row.milestone_id }),
        ...(row.error_milestone_id === null || row.error_message === null
          ? {}
          : { error: { milestoneId: row.error_milestone_id, message: row.error_message } }),
      }
    },
    setDetailing: (projectId, milestoneId) => {
      ensure(projectId)
      db.prepare('UPDATE project_path_detailing SET milestone_id = ? WHERE project_id = ?').run(
        milestoneId ?? null,
        projectId,
      )
      prune()
    },
    setError: (projectId, error) => {
      ensure(projectId)
      db.prepare(
        `UPDATE project_path_detailing SET error_milestone_id = ?, error_message = ?
         WHERE project_id = ?`,
      ).run(error?.milestoneId ?? null, error?.message ?? null, projectId)
      prune()
    },
    interruptAll: () => {
      db.prepare(
        `UPDATE project_path_detailing
         SET error_milestone_id = milestone_id, error_message = ?, milestone_id = NULL
         WHERE milestone_id IS NOT NULL`,
      ).run(INTERRUPTED)
    },
  }
}

export { createPathDetailing, migratePathDetailing }
export type { PathDetailing }
