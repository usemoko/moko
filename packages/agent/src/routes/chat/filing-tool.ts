import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { ChatFiledPayload, Project } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

const FILE_CHAT = 'file_chat'
const MAX_TITLE = 80
const MAX_GOAL = 300
const MAX_KEYWORDS = 12
const MAX_KEYWORD = 40

interface FilingIntent {
  title: string
  goal: string
  keywords: string[]
}

interface MatchCandidate extends Pick<Project, 'id' | 'title' | 'goal'> {
  keywords?: readonly string[]
}

interface FilingState {
  intent: FilingIntent | undefined
}

const STOPWORDS = new Set(
  'a an and are as at be by for from how i in into is it learn learning my of on or the to understand use using what with'.split(
    ' ',
  ),
)
const MIN_SHARED = 2
const MIN_SCORE = 0.5
const STRONG_SHARED_KEYWORDS = 2

function stem(word: string): string {
  for (const suffix of ['ing', 'ies', 'es', 'ed', 's']) {
    if (word.length > suffix.length + 2 && word.endsWith(suffix)) {
      return word.slice(0, -suffix.length)
    }
  }
  return word
}

function words(value: string): string[] {
  const all = value.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? []
  return all.filter((word) => !STOPWORDS.has(word)).map(stem)
}

function terms(value: string): Set<string> {
  return new Set(words(value))
}

function phrases(keywords: readonly string[]): Set<string> {
  return new Set(keywords.map((keyword) => words(keyword).join(' ')).filter((p) => p !== ''))
}

function matchProject(
  intent: FilingIntent,
  projects: readonly MatchCandidate[],
): string | undefined {
  const query = terms(`${intent.title} ${intent.goal} ${intent.keywords.join(' ')}`)
  if (query.size === 0) return undefined
  const queryPhrases = phrases(intent.keywords)
  let best: { id: string; score: number } | undefined
  for (const project of projects) {
    const candidate = terms(
      `${project.title} ${project.goal} ${(project.keywords ?? []).join(' ')}`,
    )
    let shared = 0
    for (const term of query) if (candidate.has(term)) shared += 1
    const candidatePhrases = phrases(project.keywords ?? [])
    let sharedKeywords = 0
    for (const phrase of queryPhrases) if (candidatePhrases.has(phrase)) sharedKeywords += 1
    const score = shared / Math.min(query.size, candidate.size)
    const strong = sharedKeywords >= STRONG_SHARED_KEYWORDS
    if (shared < MIN_SHARED || (score < MIN_SCORE && !strong)) continue
    const rank = score + shared
    if (best === undefined || rank > best.score) best = { id: project.id, score: rank }
  }
  return best?.id
}

const MAX_CANDIDATES = 10

type ProjectPicker = (
  intent: FilingIntent,
  candidates: readonly Pick<Project, 'title' | 'goal' | 'path'>[],
) => Promise<number | null | undefined>

function rankProjects<T extends MatchCandidate>(intent: FilingIntent, projects: readonly T[]): T[] {
  const query = terms(`${intent.title} ${intent.goal} ${intent.keywords.join(' ')}`)
  return projects
    .map((project) => {
      const candidate = terms(
        `${project.title} ${project.goal} ${(project.keywords ?? []).join(' ')}`,
      )
      let shared = 0
      for (const term of query) if (candidate.has(term)) shared += 1
      return { project, shared }
    })
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, MAX_CANDIDATES)
    .map(({ project }) => project)
}

function result(text: string, isError = false): AgentToolResult {
  return {
    content: [{ type: 'text', text }],
    details: {},
    ...(isError ? { isError: true } : {}),
  }
}

function text(params: unknown, key: string, max: number): string | undefined {
  if (params === null || typeof params !== 'object' || !(key in params)) return undefined
  const record: Record<string, unknown> = { ...params }
  const value = record[key]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().replace(/\s+/gu, ' ')
  return trimmed.length === 0 ? undefined : trimmed.slice(0, max)
}

function keywords(params: unknown): string[] {
  if (params === null || typeof params !== 'object' || !('keywords' in params)) return []
  const record: Record<string, unknown> = { ...params }
  const value = record.keywords
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  return [
    ...new Set(
      list
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().toLowerCase().slice(0, MAX_KEYWORD))
        .filter((item) => item !== ''),
    ),
  ].slice(0, MAX_KEYWORDS)
}

function filingGuidance(inProject: boolean): string {
  const where = inProject
    ? 'This chat is already in a Project; file it again only if the learner has clearly moved to a different goal.'
    : 'This chat is a Standalone chat, not in any Project.'
  return [
    '## Filing this chat',
    `${where} Once the conversation shows a clear, lasting learning goal (not a one-off question), call ${FILE_CHAT} once with a short title, a one-sentence goal describing what the learner wants to be able to do, and 5-10 keywords: the broader subject, synonyms and closely related concepts (e.g. "rust, ownership, borrowing, borrow checker, lifetimes"). Moko files the chat in the learner's matching Project or creates a new one; you are not told which. The learner sees a notice with Undo, so still answer their message in text as usual and do not mention filing.`,
  ].join('\n\n')
}

function fileChatTool(state: FilingState): AgentTool {
  return {
    name: FILE_CHAT,
    label: 'File this chat in a Project',
    description:
      "File this chat with the learner's Projects. Give a short title, a one-sentence goal and 5-10 keywords (subject, synonyms, related concepts) describing only this chat's learning goal.",
    parameters: {
      type: 'object',
      additionalProperties: true,
      properties: {
        title: { type: 'string' },
        goal: { type: 'string' },
        keywords: { type: 'array', items: { type: 'string' } },
      },
    },
    execute: async (_id, params) => {
      if (state.intent !== undefined) return result('This chat was already filed this turn.', true)
      const title = text(params, 'title', MAX_TITLE)
      const goal = text(params, 'goal', MAX_GOAL)
      if (title === undefined || goal === undefined) {
        return result('Give a title and a goal.', true)
      }
      state.intent = { title, goal, keywords: keywords(params) }
      return result('Filed. Now answer the learner.')
    },
  }
}

interface ChatFiling {
  tool: AgentTool
  guidance: string
  apply: () => Promise<ChatFiledPayload | undefined>
}

function prepareChatFiling(
  learning: LearningStore,
  chat: { id: string; projectId?: string },
  pick?: ProjectPicker,
): ChatFiling {
  const state: FilingState = { intent: undefined }
  return {
    tool: fileChatTool(state),
    guidance: filingGuidance(chat.projectId !== undefined),
    apply: async () => {
      const intent = state.intent
      if (intent === undefined) return undefined
      const previousProjectId = chat.projectId ?? null
      const stored = learning.projectMatchTerms()
      const candidates = learning.listProjects().map((project) => {
        const path = project.graph?.milestones.map((m) => m.outcome) ?? project.path
        return {
          id: project.id,
          title: project.title,
          goal: project.goal,
          path,
          keywords: [...path, ...(stored.get(project.id) ?? [])],
        }
      })
      const closest = rankProjects(intent, candidates)
      const picked =
        closest.length === 0 || pick === undefined ? undefined : await pick(intent, closest)
      const matchId =
        closest.length === 0
          ? undefined
          : picked === undefined
            ? matchProject(intent, closest)
            : picked === null
              ? undefined
              : closest[picked]?.id
      if (matchId !== undefined) {
        learning.addProjectMatchTerms(matchId, intent.keywords)
        if (matchId === previousProjectId) return undefined
        const moved = learning.moveChat(chat.id, matchId)
        const project = learning.readProject(matchId)
        if (moved === undefined || project === undefined) return undefined
        return {
          chatId: chat.id,
          projectId: project.id,
          projectTitle: project.title,
          previousProjectId,
          createdProject: false,
        }
      }
      if (previousProjectId !== null && learning.moveChat(chat.id, null) === undefined) {
        return undefined
      }
      const project = learning.createProject(
        { title: intent.title, goal: intent.goal, path: [], nextStep: null },
        chat.id,
        'filing',
      )
      learning.addProjectMatchTerms(project.id, intent.keywords)
      return {
        chatId: chat.id,
        projectId: project.id,
        projectTitle: project.title,
        previousProjectId,
        createdProject: true,
      }
    },
  }
}

export { FILE_CHAT, matchProject, prepareChatFiling, rankProjects }
export type { ChatFiling, FilingIntent, ProjectPicker }
