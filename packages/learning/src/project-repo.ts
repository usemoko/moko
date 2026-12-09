import type { DatabaseSync } from 'node:sqlite'

import type { ProjectRepo } from '@moko/agent-contract/project-repo'

interface ProjectRepoStore {
  read: (projectId: string) => ProjectRepo | undefined
  attach: (projectId: string, rootPath: string) => ProjectRepo | undefined
  detach: (projectId: string) => boolean
}

interface RepoRow {
  root_path: string
  attached_at: number
}

function migrateProjectRepo(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE project_repos (
      project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      root_path TEXT NOT NULL,
      attached_at INTEGER NOT NULL
    );
  `)
}

function createProjectRepoStore(db: DatabaseSync): ProjectRepoStore {
  const read = (projectId: string): ProjectRepo | undefined => {
    const row = db
      .prepare('SELECT root_path, attached_at FROM project_repos WHERE project_id = ?')
      .get(projectId) as RepoRow | undefined
    return row === undefined ? undefined : { rootPath: row.root_path, attachedAt: row.attached_at }
  }

  return {
    read,
    attach: (projectId, rootPath) => {
      const exists = db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)
      if (exists === undefined) return undefined
      db.prepare(
        `INSERT INTO project_repos (project_id, root_path, attached_at) VALUES (?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET root_path = excluded.root_path,
           attached_at = excluded.attached_at`,
      ).run(projectId, rootPath, Date.now())
      return read(projectId)
    },
    detach: (projectId) =>
      Number(db.prepare('DELETE FROM project_repos WHERE project_id = ?').run(projectId).changes) >
      0,
  }
}

export { createProjectRepoStore, migrateProjectRepo }
export type { ProjectRepoStore }
