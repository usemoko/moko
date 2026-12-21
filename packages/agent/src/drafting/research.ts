import type { AssistantMessage, Message, SimpleStreamOptions, Tool } from '@earendil-works/pi-ai'
import type { BriefGrounding } from '@moko/learning'
import { type } from 'arktype'

import { WEB_SOURCE_NON_TEXT, fetchWebSource } from '../routes/web-source.js'
import { BriefOutput, normalizeBrief } from './brief.js'
import type { Brief, BriefVersion } from './brief.js'
import { DraftProblem } from './compose.js'

interface SearchHit {
  title: string
  url: string
  snippet?: string
}

interface ToolSearchRoute {
  search: (query: string) => Promise<SearchHit[]>
  perSearchUsd?: number
}

interface HostedSearchRoute {
  hosted: {
    inject: (payload: unknown, maxSearches: number) => unknown
    searches: (event: unknown) => number
  }
  perSearchUsd?: number
}

type SearchRoute = ToolSearchRoute | HostedSearchRoute

interface SearchCost {
  searches: number
  usd: number
}

interface ResearchInput {
  goal: string
  stated: readonly string[]
  gist?: string
  concepts?: readonly string[]
  scope?: { outcome: string; conceptTags: readonly string[] }
  packages?: readonly { name: string; version: string }[]
}

interface ResearchCaps {
  searches: number
  fetches: number
}

interface Researched {
  brief: Brief
  grounding: BriefGrounding
}

type RequestHooks = Pick<SimpleStreamOptions, 'onPayload' | 'onProviderStreamEvent'>

type Complete = (
  systemPrompt: string,
  messages: Message[],
  tools: Tool[],
  hooks?: RequestHooks,
) => Promise<AssistantMessage>

const CREATION_CAPS: ResearchCaps = { searches: 5, fetches: 3 }
const DETAIL_CAPS: ResearchCaps = { searches: 2, fetches: 1 }
const PAGE_EXCERPT = 3000
const MAX_SOURCES = 8
const REGISTRY_TIMEOUT_MS = 10_000

const REGISTRIES = ['pypi', 'npm', 'crates', 'endoflife'] as const
type Registry = (typeof REGISTRIES)[number]

const REGISTRY_NAMES: Record<Registry, string> = {
  pypi: 'PyPI',
  npm: 'npm',
  crates: 'crates.io',
  endoflife: 'endoflife.date',
}

const BRIEF_TOOL: Tool = {
  name: 'submit_brief',
  description: 'Submit the research brief: sources, current versions, concepts and their edges.',
  parameters: {
    type: 'object',
    properties: {
      sources: {
        type: 'array',
        maxItems: MAX_SOURCES,
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            url: { type: 'string' },
            author: { type: 'string' },
            kind: { type: 'string' },
            date: { type: 'string' },
            feasible: { type: 'boolean' },
          },
          required: ['id', 'title', 'url', 'kind', 'feasible'],
        },
      },
      versions: {
        type: 'array',
        items: {
          type: 'object',
          properties: { name: { type: 'string' }, version: { type: 'string' } },
          required: ['name', 'version'],
        },
      },
      concepts: {
        type: 'array',
        items: {
          type: 'object',
          properties: { tag: { type: 'string' }, summary: { type: 'string' } },
          required: ['tag'],
        },
      },
      edges: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            concept: { type: 'string' },
            requires: { type: 'string' },
            source: { type: 'string' },
            judgment: { type: 'boolean' },
          },
          required: ['concept', 'requires'],
        },
      },
    },
    required: ['sources', 'versions', 'concepts', 'edges'],
  },
} as Tool

const LOOKUP_TOOL: Tool = {
  name: 'lookup_package',
  description:
    'Look up the current release of a package (pypi, npm, crates) or a product and its support dates (endoflife, e.g. python, nodejs, postgresql).',
  parameters: {
    type: 'object',
    properties: {
      registry: { type: 'string', enum: [...REGISTRIES] },
      name: { type: 'string' },
    },
    required: ['registry', 'name'],
  },
} as Tool

const FETCH_TOOL: Tool = {
  name: 'fetch_page',
  description: 'Fetch a page of official documentation and read its opening text.',
  parameters: {
    type: 'object',
    properties: { url: { type: 'string' } },
    required: ['url'],
  },
} as Tool

const SEARCH_TOOL: Tool = {
  name: 'web_search',
  description: 'Search the web. Returns titles, URLs and snippets.',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string' } },
    required: ['query'],
  },
} as Tool

function systemPrompt(caps: ResearchCaps, searchable: boolean): string {
  return [
    "You research an adult learner's goal and submit a short brief (about 2k tokens).",
    searchable
      ? `You may call web_search and lookup_package at most ${caps.searches} times in total, and fetch_page at most ${caps.fetches} times.`
      : `There is no web search. You may call lookup_package at most ${caps.searches} times and fetch_page (official docs) at most ${caps.fetches} times.`,
    'Then call submit_brief exactly once.',
    `sources: at most ${MAX_SOURCES} things a learner would read (docs, papers, engineering posts), each with an id, title, url, author and date when known, kind, and feasible = whether it passes all four questions: it names one mechanism; a test can drive that mechanism in one process with no I/O; its prerequisites are covered; each stage fits one sitting. Moko fetches every url and drops the ones it cannot reach, so give exact urls.`,
    'versions: current versions of the tools the goal involves.',
    'concepts: 4-30 short lowercase Concept tags the goal needs. When the learner pursues more than one thread, cover the concepts each thread needs, not only the first.',
    'edges: concept requires concept. Each edge cites a source id, or sets judgment true when it is your own judgment.',
  ].join('\n')
}

function researchPrompt(input: ResearchInput): string {
  return [
    `Goal: ${input.goal}`,
    ...(input.stated.length === 0
      ? []
      : ['What the learner has told Moko:', ...input.stated.map((s) => `- ${s}`)]),
    ...(input.gist === undefined || input.gist.trim() === ''
      ? []
      : ['What the learner confirmed while planning:', input.gist.trim()]),
    ...(input.concepts === undefined || input.concepts.length === 0
      ? []
      : [`Concepts the current direction already covers: ${input.concepts.join(', ')}`]),
    ...(input.packages === undefined || input.packages.length === 0
      ? []
      : [
          "Packages in the learner's project folder (from its manifests):",
          ...input.packages.map((p) => `- ${p.name} ${p.version}`),
        ]),
    ...(input.scope === undefined
      ? []
      : [
          `Research only this milestone: ${input.scope.outcome}`,
          `Its concept tags: ${input.scope.conceptTags.join(', ')}`,
        ]),
  ].join('\n')
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'moko (https://github.com/usemoko/moko)' },
    signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`${response.status}`)
  return response.json()
}

const PypiRelease = type({ info: { version: 'string > 0' } })
const NpmRelease = type({ version: 'string > 0' })
const CrateRelease = type({
  crate: { 'max_stable_version?': 'string | null', max_version: 'string > 0' },
})
const EolCycles = type({
  cycle: 'string | number',
  'latest?': 'string | number',
  'eol?': 'string | boolean',
}).array()

async function lookupRegistry(registry: Registry, name: string): Promise<BriefVersion | undefined> {
  const id = encodeURIComponent(name.trim())
  try {
    switch (registry) {
      case 'pypi': {
        const found = PypiRelease(await getJson(`https://pypi.org/pypi/${id}/json`))
        return found instanceof type.errors ? undefined : { name, version: found.info.version }
      }
      case 'npm': {
        const scoped = name.trim().startsWith('@')
          ? `@${encodeURIComponent(name.trim().slice(1))}`
          : id
        const found = NpmRelease(await getJson(`https://registry.npmjs.org/${scoped}/latest`))
        return found instanceof type.errors ? undefined : { name, version: found.version }
      }
      case 'crates': {
        const found = CrateRelease(await getJson(`https://crates.io/api/v1/crates/${id}`))
        return found instanceof type.errors
          ? undefined
          : { name, version: found.crate.max_stable_version ?? found.crate.max_version }
      }
      case 'endoflife': {
        const found = EolCycles(await getJson(`https://endoflife.date/api/${id}.json`))
        if (found instanceof type.errors || found[0] === undefined) return undefined
        const latest = found[0]
        const eol = typeof latest.eol === 'string' ? `, supported until ${latest.eol}` : ''
        return { name, version: `${String(latest.latest ?? latest.cycle)}${eol}` }
      }
    }
  } catch {
    return undefined
  }
}

interface Page {
  title: string
  text: string
}

async function reach(url: string): Promise<Page | undefined> {
  try {
    const fetched = await fetchWebSource(url)
    return { title: fetched.name, text: fetched.text }
  } catch (error) {
    if (error instanceof Error && error.message === WEB_SOURCE_NON_TEXT)
      return { title: url, text: '' }
    return undefined
  }
}

const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase()

async function research(
  complete: Complete,
  input: ResearchInput,
  options: { route?: SearchRoute; caps?: ResearchCaps } = {},
): Promise<Researched> {
  const caps = options.caps ?? (input.scope === undefined ? CREATION_CAPS : DETAIL_CAPS)
  const route = options.route
  const toolRoute = route !== undefined && 'search' in route ? route : undefined
  const hosted = route !== undefined && 'hosted' in route ? route.hosted : undefined
  const tools = [
    BRIEF_TOOL,
    LOOKUP_TOOL,
    FETCH_TOOL,
    ...(toolRoute === undefined ? [] : [SEARCH_TOOL]),
  ]
  const prompt = systemPrompt(caps, route !== undefined)
  const messages: Message[] = [
    { role: 'user', content: researchPrompt(input), timestamp: Date.now() },
  ]
  const facts: BriefVersion[] = []
  const fetched = new Map<string, Page>()
  let searches = 0
  let fetches = 0
  let webSearches = 0

  const run = async (name: string, args: Record<string, unknown>): Promise<string> => {
    if (name === LOOKUP_TOOL.name || name === SEARCH_TOOL.name) {
      if (searches >= caps.searches) return 'Search cap reached. Submit the brief now.'
      searches += 1
    }
    if (name === LOOKUP_TOOL.name) {
      const registry = REGISTRIES.find((r) => r === args.registry)
      const pkg = text(args.name)
      if (registry === undefined || pkg === undefined) return 'Give a registry and a name.'
      const found = await lookupRegistry(registry, pkg)
      if (found === undefined) return `${pkg} was not found on ${REGISTRY_NAMES[registry]}.`
      facts.push({ ...found, registry: REGISTRY_NAMES[registry] })
      return `${REGISTRY_NAMES[registry]}: ${found.name} ${found.version}`
    }
    if (name === SEARCH_TOOL.name) {
      const query = text(args.query)
      if (toolRoute === undefined || query === undefined) return 'Give a query.'
      webSearches += 1
      const hits = await toolRoute.search(query).catch(() => [])
      if (hits.length === 0) return 'No results.'
      return hits
        .slice(0, 8)
        .map((h) => `- ${h.title} <${h.url}>${h.snippet === undefined ? '' : `: ${h.snippet}`}`)
        .join('\n')
    }
    if (name === FETCH_TOOL.name) {
      if (fetches >= caps.fetches) return 'Fetch cap reached. Submit the brief now.'
      fetches += 1
      const url = text(args.url)
      if (url === undefined) return 'Give a url.'
      const page = await reach(url)
      if (page === undefined) return 'That page could not be fetched.'
      fetched.set(url, page)
      return `${page.title}\n${page.text.slice(0, PAGE_EXCERPT)}`
    }
    return `Unknown tool ${name}.`
  }

  const rounds = caps.searches + caps.fetches + 2
  let submitted: unknown
  for (let round = 0; round <= rounds && submitted === undefined; round += 1) {
    const last = round === rounds
    const left = caps.searches - searches
    const hooks: RequestHooks | undefined =
      hosted === undefined || last || left <= 0
        ? undefined
        : {
            onPayload: (payload) => hosted.inject(payload, left),
            onProviderStreamEvent: (event) => {
              const ran = hosted.searches(event)
              searches += ran
              webSearches += ran
            },
          }
    const reply = await complete(prompt, messages, last ? [BRIEF_TOOL] : tools, hooks)
    if (reply.stopReason === 'error' || reply.stopReason === 'aborted') {
      throw new DraftProblem(reply.errorMessage?.trim() || 'provider request failed')
    }
    const calls = reply.content.filter((b) => b.type === 'toolCall')
    const brief = calls.find((c) => c.name === BRIEF_TOOL.name)
    if (brief !== undefined) {
      if (brief.argumentsError !== undefined)
        throw new DraftProblem('model did not call submit_brief')
      submitted = brief.arguments
      break
    }
    messages.push(reply)
    if (calls.length === 0) {
      messages.push({ role: 'user', content: 'Call submit_brief now.', timestamp: Date.now() })
      continue
    }
    for (const call of calls) {
      const answer = await run(call.name, call.arguments)
      messages.push({
        role: 'toolResult',
        toolCallId: call.id,
        toolName: call.name,
        content: [{ type: 'text', text: answer }],
        isError: false,
        timestamp: Date.now(),
      })
    }
  }
  if (submitted === undefined) throw new DraftProblem('model did not call submit_brief')

  const output = BriefOutput(submitted)
  if (output instanceof type.errors) throw new DraftProblem(`malformed brief: ${output.summary}`)

  const candidates = output.sources.slice(0, MAX_SOURCES)
  const reached = await Promise.all(
    candidates.map(async (s) =>
      s.url === undefined ? false : fetched.has(s.url) || (await reach(s.url)) !== undefined,
    ),
  )
  const sources = candidates.filter((_, i) => reached[i])
  const versions = [
    ...facts,
    ...output.versions.filter((v) => !facts.some((f) => sameName(f.name, v.name))),
  ]
  const brief = normalizeBrief(input.goal, { ...output, sources, versions })
  const checked = [...sources.map((s) => s.title), ...facts.map((f) => `${f.registry} ${f.name}`)]
  const grounding: BriefGrounding =
    webSearches > 0 ? 'hosted' : checked.length > 0 ? 'registry' : 'none'
  const perSearch = route?.perSearchUsd
  const searchCost: SearchCost | undefined =
    perSearch === undefined || webSearches === 0
      ? undefined
      : { searches: webSearches, usd: Math.round(webSearches * perSearch * 1000) / 1000 }
  return {
    brief: { ...brief, checked, ...(searchCost === undefined ? {} : { searchCost }) },
    grounding,
  }
}

export { research }
export type {
  Complete,
  HostedSearchRoute,
  RequestHooks,
  ResearchCaps,
  ResearchInput,
  Researched,
  SearchCost,
  SearchHit,
  SearchRoute,
  ToolSearchRoute,
}
