import type { DatabaseSync } from 'node:sqlite'

import type { PathGraph } from '@moko/agent-contract'

import { normalizeConceptTag, scopeTags } from './scope-state.js'
import type { Scope } from './scope-state.js'
import type { ScopeTags } from './teaching-policy.js'

function scopeProblems(scope: Scope): string {
  return `SELECT p.id FROM practice_problems p JOIN chats c ON c.id = p.chat_id
          WHERE ${scope.kind === 'project' ? 'c.project_id' : 'c.id'} = ?`
}

function retag(tags: readonly string[], from: string, to: string): string[] {
  const moved = tags.map((tag) => (normalizeConceptTag(tag) === from ? to : tag))
  return [...new Set(moved)]
}

function moveGraphTag(db: DatabaseSync, projectId: string, from: string, to: string): void {
  const row = db.prepare('SELECT graph FROM projects WHERE id = ?').get(projectId) as
    | { graph: string | null }
    | undefined
  if (row === undefined || row.graph === null) return
  const graph = JSON.parse(row.graph) as PathGraph
  const next: PathGraph = {
    ...graph,
    milestones: graph.milestones.map((milestone) => ({
      ...milestone,
      conceptTags: retag(milestone.conceptTags, from, to),
      ...(milestone.steps === undefined
        ? {}
        : {
            steps: milestone.steps.map((step) => ({
              ...step,
              conceptTags: retag(step.conceptTags, from, to),
            })),
          }),
    })),
  }
  db.prepare('UPDATE projects SET graph = ? WHERE id = ?').run(JSON.stringify(next), projectId)
}

function moveTag(db: DatabaseSync, scope: Scope, from: string, to: string): void {
  db.prepare(
    `UPDATE OR IGNORE concept_tags SET tag = ? WHERE tag = ? AND problem_id IN (${scopeProblems(scope)})`,
  ).run(to, from, scope.id)
  db.prepare(
    `DELETE FROM concept_tags WHERE tag = ? AND problem_id IN (${scopeProblems(scope)})`,
  ).run(from, scope.id)
  if (scope.kind === 'project') {
    db.prepare(
      'UPDATE OR IGNORE project_path_tags SET tag = ? WHERE project_id = ? AND tag = ?',
    ).run(to, scope.id, from)
    db.prepare('DELETE FROM project_path_tags WHERE project_id = ? AND tag = ?').run(scope.id, from)
    moveGraphTag(db, scope.id, from, to)
  }
  db.prepare('UPDATE teaching_checks SET tag = ? WHERE scope_key = ? AND tag = ?').run(
    to,
    scope.id,
    from,
  )
  db.prepare(
    'UPDATE adaptations SET tag = ? WHERE scope_kind = ? AND scope_id = ? AND tag = ?',
  ).run(to, scope.kind, scope.id, from)
}

function createScopeTagEdits(db: DatabaseSync): ScopeTags {
  return {
    list: (scope) => scopeTags(db, scope),
    normalize: (raw) => normalizeConceptTag(raw),
    rename: (scope, from, to) => moveTag(db, scope, from, to),
    merge: (scope, from, into) => moveTag(db, scope, from, into),
  }
}

export { createScopeTagEdits }
