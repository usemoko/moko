import type { DatabaseSync } from 'node:sqlite'

import type { IndependenceCounts, ProjectIndependence } from '@moko/agent-contract/independence'

type Kind = keyof IndependenceCounts

interface WorkRow {
  problem_id: string
  kind: Kind
}

const PROJECT_WORK = `
  SELECT a.problem_id AS problem_id, a.classification AS kind
  FROM practice_attempts a
  JOIN practice_problems p ON p.id = a.problem_id
  JOIN chats c ON c.id = p.chat_id
  WHERE c.project_id = ?
  UNION ALL
  SELECT p.id AS problem_id, 'revealed' AS kind
  FROM practice_problems p
  JOIN chats c ON c.id = p.chat_id
  WHERE c.project_id = ? AND p.status = 'revealed'`

const PROJECT_TAGS = `
  SELECT t.problem_id AS problem_id, t.tag AS tag
  FROM concept_tags t
  JOIN practice_problems p ON p.id = t.problem_id
  JOIN chats c ON c.id = p.chat_id
  WHERE c.project_id = ?
  ORDER BY t.rowid ASC`

function emptyCounts(): IndependenceCounts {
  return { independent: 0, assisted: 0, revealed: 0 }
}

function projectIndependence(db: DatabaseSync, projectId: string): ProjectIndependence {
  const rows = db.prepare(PROJECT_WORK).all(projectId, projectId) as unknown as WorkRow[]
  const tagRows = db.prepare(PROJECT_TAGS).all(projectId) as { problem_id: string; tag: string }[]
  const tagsByProblem = new Map<string, string[]>()
  const byTag = new Map<string, IndependenceCounts>()
  for (const { problem_id: problemId, tag } of tagRows) {
    tagsByProblem.set(problemId, [...(tagsByProblem.get(problemId) ?? []), tag])
    if (!byTag.has(tag)) byTag.set(tag, emptyCounts())
  }
  const total = emptyCounts()
  const untagged = emptyCounts()
  for (const row of rows) {
    total[row.kind] += 1
    const tags = tagsByProblem.get(row.problem_id) ?? []
    if (tags.length === 0) untagged[row.kind] += 1
    for (const tag of tags) {
      const counts = byTag.get(tag)
      if (counts !== undefined) counts[row.kind] += 1
    }
  }
  return { total, byTag: [...byTag].map(([tag, counts]) => ({ tag, counts })), untagged }
}

export { projectIndependence }
