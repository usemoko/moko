import type { FocusReturnOffer } from '@moko/agent-contract/focus'

import { problemTags, projectScopeState } from './scope-state.js'
import type { Scope, ScopeAttempt, ScopeTagState } from './scope-state.js'

type DatabaseSync = Parameters<typeof projectScopeState>[0]

const STICKING_WINDOW = 3
const STICKING_THRESHOLD = 2
const MAX_RETURN_OFFERS = 2

function isStruggling(attempt: ScopeAttempt): boolean {
  return attempt.outcome === 'partial' || attempt.outcome === 'not_yet'
}

function deriveReturnOffers(
  byTag: readonly ScopeTagState[],
  latestProblemTags: readonly string[],
): FocusReturnOffer[] {
  const offers: FocusReturnOffer[] = []
  for (const state of byTag) {
    if (latestProblemTags.includes(state.tag)) {
      continue
    }
    const struggling = state.attempts
      .slice(-STICKING_WINDOW)
      .filter((attempt) => isStruggling(attempt))
    if (struggling.length < STICKING_THRESHOLD) {
      continue
    }
    offers.push({ tag: state.tag, attemptIds: struggling.map((attempt) => attempt.attemptId) })
    if (offers.length === MAX_RETURN_OFFERS) {
      break
    }
  }
  return offers
}

function latestProblemId(db: DatabaseSync, scope: Scope): string | undefined {
  const row = db
    .prepare(
      `SELECT p.id AS id FROM practice_problems p JOIN chats c ON c.id = p.chat_id
       WHERE ${scope.kind === 'project' ? 'c.project_id = ?' : 'c.id = ?'}
       ORDER BY p.created_at DESC, p.rowid DESC LIMIT 1`,
    )
    .get(scope.id) as { id: string } | undefined
  return row?.id
}

function readReturnOffers(db: DatabaseSync, scope: Scope): FocusReturnOffer[] {
  const latest = latestProblemId(db, scope)
  if (latest === undefined) {
    return []
  }
  return deriveReturnOffers(projectScopeState(db, scope).byTag, problemTags(db, latest))
}

export { deriveReturnOffers, MAX_RETURN_OFFERS, readReturnOffers }
