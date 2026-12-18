import type { DatabaseSync } from 'node:sqlite'

import type { DirectionPlan, DirectionPlanStage } from '@moko/agent-contract'

interface StoredPlan extends DirectionPlan {
  projectId: string
  turns: number
  gist?: string
}

type PlanPatch = Partial<
  Pick<
    StoredPlan,
    | 'stage'
    | 'turns'
    | 'gist'
    | 'lessEvidence'
    | 'refinedGoal'
    | 'goalDecision'
    | 'remember'
    | 'proposalId'
  >
> & { error?: string | null }

interface DirectionPlans {
  dismissBanner: (projectId: string) => void
  bannerDismissed: (projectId: string) => boolean
  insert: (chatId: string, projectId: string) => void
  forChat: (chatId: string) => StoredPlan | undefined
  latest: (projectId: string) => StoredPlan | undefined
  update: (chatId: string, patch: PlanPatch) => StoredPlan | undefined
  earlierLearnerMessages: (projectId: string, maxChars: number) => string[]
}

interface PlanRow {
  chat_id: string
  project_id: string
  stage: DirectionPlanStage
  turns: number
  gist: string | null
  less_evidence: number
  refined_goal: string | null
  goal_decision: 'use' | 'keep' | null
  remember: string
  proposal_id: string | null
  error: string | null
}

function migrateDirectionPlans(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE direction_plans (
      chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      stage TEXT NOT NULL,
      turns INTEGER NOT NULL DEFAULT 0,
      gist TEXT,
      less_evidence INTEGER NOT NULL DEFAULT 0,
      refined_goal TEXT,
      goal_decision TEXT CHECK (goal_decision IN ('use', 'keep')),
      remember TEXT NOT NULL DEFAULT '[]',
      proposal_id TEXT,
      error TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX idx_direction_plans_project ON direction_plans(project_id, created_at);
    CREATE TABLE direction_banner_dismissals (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      dismissed_at INTEGER NOT NULL
    );
  `)
}

const COLUMNS =
  'chat_id, project_id, stage, turns, gist, less_evidence, refined_goal, goal_decision, remember, proposal_id, error'

function toPlan(row: PlanRow): StoredPlan {
  return {
    chatId: row.chat_id,
    projectId: row.project_id,
    stage: row.stage,
    turns: row.turns,
    lessEvidence: row.less_evidence === 1,
    remember: JSON.parse(row.remember) as string[],
    ...(row.gist === null ? {} : { gist: row.gist }),
    ...(row.refined_goal === null ? {} : { refinedGoal: row.refined_goal }),
    ...(row.goal_decision === null ? {} : { goalDecision: row.goal_decision }),
    ...(row.proposal_id === null ? {} : { proposalId: row.proposal_id }),
    ...(row.error === null ? {} : { error: row.error }),
  }
}

const PATCH_COLUMNS: Record<keyof PlanPatch, string> = {
  stage: 'stage',
  turns: 'turns',
  gist: 'gist',
  lessEvidence: 'less_evidence',
  refinedGoal: 'refined_goal',
  goalDecision: 'goal_decision',
  remember: 'remember',
  proposalId: 'proposal_id',
  error: 'error',
}

function createDirectionPlans(db: DatabaseSync): DirectionPlans {
  const forChat = (chatId: string): StoredPlan | undefined => {
    const row = db
      .prepare(`SELECT ${COLUMNS} FROM direction_plans WHERE chat_id = ?`)
      .get(chatId) as PlanRow | undefined
    return row === undefined ? undefined : toPlan(row)
  }
  return {
    dismissBanner: (projectId) => {
      db.prepare(
        'INSERT OR IGNORE INTO direction_banner_dismissals (project_id, dismissed_at) VALUES (?, ?)',
      ).run(projectId, Date.now())
    },
    bannerDismissed: (projectId) =>
      db
        .prepare('SELECT 1 FROM direction_banner_dismissals WHERE project_id = ?')
        .get(projectId) !== undefined,
    insert: (chatId, projectId) => {
      db.prepare(
        "INSERT INTO direction_plans (chat_id, project_id, stage, created_at) VALUES (?, ?, 'questions', ?)",
      ).run(chatId, projectId, Date.now())
    },
    forChat,
    latest: (projectId) => {
      const row = db
        .prepare(
          `SELECT ${COLUMNS} FROM direction_plans WHERE project_id = ?
           ORDER BY created_at DESC, rowid DESC LIMIT 1`,
        )
        .get(projectId) as PlanRow | undefined
      return row === undefined ? undefined : toPlan(row)
    },
    earlierLearnerMessages: (projectId, maxChars) => {
      const rows = db
        .prepare(
          `SELECT m.text FROM messages m JOIN chats c ON c.id = m.chat_id
           WHERE c.project_id = ? AND m.role = 'user'
             AND c.id NOT IN (SELECT chat_id FROM direction_plans)
           ORDER BY m.created_at DESC, m.id DESC`,
        )
        .iterate(projectId) as Iterable<{ text: string }>
      const picked: string[] = []
      let used = 0
      for (const { text } of rows) {
        const trimmed = text.trim()
        if (trimmed === '') continue
        if (used + trimmed.length > maxChars) {
          if (picked.length === 0) picked.push(trimmed.slice(0, maxChars))
          break
        }
        picked.push(trimmed)
        used += trimmed.length
      }
      return picked
    },
    update: (chatId, patch) => {
      const entries = Object.entries(patch).filter(([, value]) => value !== undefined) as [
        keyof PlanPatch,
        unknown,
      ][]
      if (entries.length > 0) {
        const values = entries.map(([key, value]) =>
          key === 'remember'
            ? JSON.stringify(value)
            : key === 'lessEvidence'
              ? value
                ? 1
                : 0
              : (value as string | number | null),
        )
        db.prepare(
          `UPDATE direction_plans SET ${entries.map(([key]) => `${PATCH_COLUMNS[key]} = ?`).join(', ')} WHERE chat_id = ?`,
        ).run(...values, chatId)
      }
      return forChat(chatId)
    },
  }
}

export { createDirectionPlans, migrateDirectionPlans }
export type { DirectionPlans, PlanPatch, StoredPlan }
