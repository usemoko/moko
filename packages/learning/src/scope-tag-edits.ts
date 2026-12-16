import type { DatabaseSync } from 'node:sqlite'

import { normalizeConceptTag, scopeTags } from './scope-state.js'
import type { Scope } from './scope-state.js'
import type { ScopeTags } from './teaching-policy.js'

function scopeProblems(scope: Scope): string {
  return `SELECT p.id FROM practice_problems p JOIN chats c ON c.id = p.chat_id
          WHERE ${scope.kind === 'project' ? 'c.project_id' : 'c.id'} = ?`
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
