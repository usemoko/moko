// A deliberately small, in-memory simulation of the agreed learner journey.
export interface Page {
  id: string
  title: string
  section?: boolean
  parent: string | null
  unlock?: 'previous'
  completion?: 'children'
}
export type ProgressState = Record<string, 'in progress' | 'completed'>
export const pages: Page[] = [
  { id: 'foundations', title: 'Foundations', section: true, parent: null },
  { id: 'request-response', title: 'Request & response', parent: 'foundations' },
  { id: 'caching', title: 'Caching', parent: 'foundations', unlock: 'previous' },
  { id: 'cdn', title: 'Content delivery networks', parent: 'foundations', unlock: 'previous' },
  { id: 'storage', title: 'Data & storage', section: true, parent: null },
  { id: 'databases', title: 'Choosing a database', parent: 'storage', completion: 'children' },
  { id: 'sql', title: 'Relational databases', parent: 'databases' },
  { id: 'document', title: 'Document databases', parent: 'databases', unlock: 'previous' },
  { id: 'replication', title: 'Replication', parent: 'storage', unlock: 'previous' },
]

export const pageById = (id: string) => pages.find((page) => page.id === id)!
export const initialProgress = (): ProgressState => ({
  'request-response': 'completed',
  caching: 'in progress',
})
export const children = (id: string | null) => pages.filter((page) => page.parent === id)
export function previousSibling(page: Page) {
  const siblings = children(page.parent)
  return siblings[siblings.findIndex((sibling) => sibling.id === page.id) - 1]
}
export function descendants(id: string): Page[] {
  return children(id).flatMap((child) => [child].concat(descendants(child.id)))
}
export function isLocked(page: Page, progress: ProgressState) {
  if (page.section || page.unlock !== 'previous') return false
  const previous = previousSibling(page)
  if (!previous) return false
  if (previous.section) {
    return descendants(previous.id).some(
      (child) => !child.section && progress[child.id] !== 'completed',
    )
  }
  return progress[previous.id] !== 'completed'
}
export function completionReason(page: Page, progress: ProgressState) {
  if (page.section) return 'Sections group Topics and do not have Progress.'
  if (isLocked(page, progress)) return `Complete ${previousSibling(page).title} to change Progress.`
  if (page.completion === 'children') {
    const remaining = children(page.id).filter((child) => progress[child.id] !== 'completed')
    if (remaining.length)
      return `Complete all ${children(page.id).length} child Topics first (${remaining.length} remaining).`
  }
  return ''
}
export function visit(page: Page, progress: ProgressState): ProgressState {
  if (page.section || isLocked(page, progress) || progress[page.id]) return { ...progress }
  return { ...progress, [page.id]: 'in progress' }
}
export function changeProgress(page: Page, progress: ProgressState): ProgressState {
  if (page.section || isLocked(page, progress)) return { ...progress }
  if (progress[page.id] === 'completed') return { ...progress, [page.id]: 'in progress' }
  if (completionReason(page, progress)) return { ...progress }
  return { ...progress, [page.id]: 'completed' }
}
