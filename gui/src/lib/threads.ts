import type { ChatSummary, Project } from '@moko/agent-contract'

export const UNSORTED = 'Unsorted'

export function projectThreads(
  project: Pick<Project, 'id' | 'graph'> | undefined,
  chats: readonly Pick<ChatSummary, 'projectId' | 'thread'>[],
): string[] {
  if (project === undefined) return []
  const names = [
    ...(project.graph?.milestones ?? []).flatMap((m) => (m.thread === undefined ? [] : [m.thread])),
    ...chats
      .filter((chat) => chat.projectId === project.id)
      .flatMap((chat) => (chat.thread === undefined ? [] : [chat.thread])),
  ]
  return [...new Set(names)]
}

type Graph = NonNullable<Project['graph']>
type Progress = NonNullable<Project['progress']>['milestones'][number]

export function graphThreads(graph: Graph): string[] {
  return [...new Set(graph.milestones.flatMap((m) => (m.thread === undefined ? [] : [m.thread])))]
}

export function threadNexts(
  graph: Graph,
  progressFor: (id: string) => Progress | undefined,
): Map<string, string> {
  const nexts = new Map<string, string>()
  for (const thread of graphThreads(graph)) {
    const own = graph.milestones.filter((m) => m.thread === thread)
    const picked = own.find((m) => m.id === graph.suggestedNext)
    const open = own.find((m) => {
      const state = progressFor(m.id)
      return state?.available === true && !state.shown && !state.movedOn
    })
    const next = picked ?? open
    if (next !== undefined) nexts.set(thread, next.id)
  }
  return nexts
}
