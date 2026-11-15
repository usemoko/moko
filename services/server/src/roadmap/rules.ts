/**
 * Pure Unlock/Completion rule evaluation for Roadmap Topics (see
 * packages/db/GLOSSARY.md): the Unlock rule decides when a Topic becomes
 * workable, the Completion rule decides when it may be marked completed.
 * No I/O here — callers build a {@link RuleContext} once per request from
 * the Roadmap's Topics and the user's completed-Topic ids.
 */

/** The subset of a Topic the rules evaluate. */
interface RuleTopic {
  id: string
  parentId: string | null
  type: 'section' | 'topic'
  sortOrder: number
  unlockRule: 'always' | 'previous_sibling'
  completionRule: 'self' | 'children_all' | 'children_count'
  completionRuleCount: number | null
}

/** Why a Topic is Locked; null when it is not Locked. */
type LockReason = 'previous_sibling_incomplete' | null

/** The server-computed Locked state of one Topic. */
interface UnlockState {
  locked: boolean
  lockReason: LockReason
}

/** Everything rule evaluation needs, built once per request. */
interface RuleContext {
  childrenOf: Map<string | null, RuleTopic[]>
  completedIds: ReadonlySet<string>
}

/** Groups nodes by their parent id, preserving the input order.
 * @param {T[]} nodes - the nodes to group.
 * @returns {Map<string | null, T[]>} children per parent id (null = roots).
 */
function groupByParentId<T extends { parentId: string | null }>(
  nodes: T[],
): Map<string | null, T[]> {
  const groups = new Map<string | null, T[]>()
  for (const current of nodes) {
    const list = groups.get(current.parentId) ?? []
    list.push(current)
    groups.set(current.parentId, list)
  }
  return groups
}

/** Builds the shared context for one round of rule evaluation.
 * @param {RuleTopic[]} topics - every Topic in the Roadmap.
 * @param {ReadonlySet<string>} completedIds - ids of the user's completed Topics.
 * @returns {RuleContext} the evaluation context.
 */
function createRuleContext(topics: RuleTopic[], completedIds: ReadonlySet<string>): RuleContext {
  return { childrenOf: groupByParentId(topics), completedIds }
}

/** Collects the ids of all real Topics descended from a node.
 * @param {RuleTopic} node - the node whose descendants to collect.
 * @param {RuleContext} context - the evaluation context.
 * @returns {string[]} ids of descendant real Topics (sections excluded).
 */
function collectRealTopicIds(node: RuleTopic, context: RuleContext): string[] {
  const ids: string[] = []
  const stack: RuleTopic[] = [node]
  while (stack.length > 0) {
    const current = stack.pop() as RuleTopic
    if (current.type === 'topic') {
      ids.push(current.id)
    }
    stack.push(...(context.childrenOf.get(current.id) ?? []))
  }
  return ids
}

/** Finds a Topic's previous sibling: the same-parent Topic with the next
 * lower sortOrder, of any type.
 * @param {RuleTopic} topic - the Topic whose sibling to find.
 * @param {RuleTopic[]} siblings - all Topics sharing its parent.
 * @returns {RuleTopic | undefined} the previous sibling, if any.
 */
function findPreviousSibling(topic: RuleTopic, siblings: RuleTopic[]): RuleTopic | undefined {
  return siblings
    .filter((candidate) => candidate.sortOrder < topic.sortOrder)
    .toSorted((a, b) => b.sortOrder - a.sortOrder)[0]
}

/** Decides whether a previous sibling is satisfied for the Unlock rule: a
 * real Topic is satisfied when completed; a section sibling counts as
 * satisfied iff all its descendant real Topics are completed.
 * @param {RuleTopic} sibling - the previous sibling.
 * @param {RuleContext} context - the evaluation context.
 * @returns {boolean} true when the sibling poses no barrier.
 */
function isSiblingSatisfied(sibling: RuleTopic, context: RuleContext): boolean {
  if (sibling.type === 'topic') {
    return context.completedIds.has(sibling.id)
  }
  return collectRealTopicIds(sibling, context).every((id) => context.completedIds.has(id))
}

/** Evaluates a Topic's Unlock rule against the user's current Progress.
 * A Topic with no previous sibling is always unlocked.
 * @param {RuleTopic} topic - the Topic to evaluate.
 * @param {RuleContext} context - the evaluation context.
 * @returns {UnlockState} whether the Topic is Locked, and why.
 */
function evaluateUnlock(topic: RuleTopic, context: RuleContext): UnlockState {
  const siblings = context.childrenOf.get(topic.parentId) ?? []
  const previous = topic.unlockRule === 'always' ? undefined : findPreviousSibling(topic, siblings)
  if (!previous || isSiblingSatisfied(previous, context)) {
    // oxlint-disable-next-line unicorn/no-null -- contract: unlocked serializes lockReason as null
    return { locked: false, lockReason: null }
  }
  return { locked: true, lockReason: 'previous_sibling_incomplete' }
}

/** Evaluates a Topic's Completion rule against the user's current Progress;
 * decides whether marking the Topic completed is allowed.
 * @param {RuleTopic} topic - the Topic to evaluate.
 * @param {RuleContext} context - the evaluation context.
 * @returns {boolean} true when the Completion rule is met.
 */
function isCompletionAllowed(topic: RuleTopic, context: RuleContext): boolean {
  if (topic.completionRule === 'self') {
    return true
  }
  const children = (context.childrenOf.get(topic.id) ?? []).filter(
    (candidate) => candidate.type === 'topic',
  )
  if (topic.completionRule === 'children_all') {
    return children.every((child) => context.completedIds.has(child.id))
  }
  // The column is nullable — only the seed schema enforces presence — so a
  // missing count means the rule can never be met.
  return (
    // oxlint-disable-next-line unicorn/no-null -- DB NULL: missing rule count
    topic.completionRuleCount !== null &&
    children.filter((child) => context.completedIds.has(child.id)).length >=
      topic.completionRuleCount
  )
}

export {
  createRuleContext,
  evaluateUnlock,
  groupByParentId,
  isCompletionAllowed,
  type LockReason,
  type RuleContext,
  type RuleTopic,
  type UnlockState,
}
