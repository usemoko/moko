import type { Api, Credential, Model } from '@earendil-works/pi-ai'

import type { HostedSearchRoute, SearchRoute } from './research.js'

interface Account {
  model: Model<Api>
  credential: Credential
}

type Payload = Record<string, unknown>

const isRecord = (value: unknown): value is Payload =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const toolsOf = (payload: Payload): unknown[] => (Array.isArray(payload.tools) ? payload.tools : [])

const TEN_PER_THOUSAND = 0.01

const ANTHROPIC: HostedSearchRoute = {
  perSearchUsd: TEN_PER_THOUSAND,
  hosted: {
    inject: (payload, maxSearches) =>
      isRecord(payload)
        ? {
            ...payload,
            tools: [
              ...toolsOf(payload),
              { type: 'web_search_20250305', name: 'web_search', max_uses: maxSearches },
            ],
          }
        : undefined,
    searches: (event) =>
      isRecord(event) &&
      event.type === 'content_block_start' &&
      isRecord(event.content_block) &&
      event.content_block.type === 'server_tool_use' &&
      event.content_block.name === 'web_search'
        ? 1
        : 0,
  },
}

const responsesSearches = (event: unknown): number =>
  isRecord(event) &&
  event.type === 'response.output_item.done' &&
  isRecord(event.item) &&
  event.item.type === 'web_search_call'
    ? 1
    : 0

const OPENAI: HostedSearchRoute = {
  perSearchUsd: TEN_PER_THOUSAND,
  hosted: {
    inject: (payload, maxSearches) =>
      isRecord(payload)
        ? {
            ...payload,
            tools: [...toolsOf(payload), { type: 'web_search' }],
            max_tool_calls: maxSearches,
          }
        : undefined,
    searches: responsesSearches,
  },
}

const CODEX: HostedSearchRoute = {
  hosted: {
    inject: (payload) =>
      isRecord(payload)
        ? {
            ...payload,
            tools: [...toolsOf(payload), { type: 'web_search', external_web_access: true }],
          }
        : undefined,
    searches: responsesSearches,
  },
}

const GEMINI: HostedSearchRoute = {
  perSearchUsd: 0.014,
  hosted: {
    inject: (payload) => {
      if (!isRecord(payload)) return undefined
      const config = isRecord(payload.config) ? payload.config : {}
      const toolConfig = isRecord(config.toolConfig) ? config.toolConfig : {}
      const calling = isRecord(toolConfig.functionCallingConfig)
        ? toolConfig.functionCallingConfig
        : {}
      return {
        ...payload,
        config: {
          ...config,
          tools: [...toolsOf(config), { googleSearch: {} }],
          toolConfig: {
            ...toolConfig,
            functionCallingConfig: { ...calling, mode: 'VALIDATED' },
            includeServerSideToolInvocations: true,
          },
        },
      }
    },
    searches: (event) => {
      if (!isRecord(event) || !Array.isArray(event.candidates)) return 0
      const candidate: unknown = event.candidates[0]
      if (!isRecord(candidate) || !isRecord(candidate.groundingMetadata)) return 0
      const queries = candidate.groundingMetadata.webSearchQueries
      return Array.isArray(queries) ? queries.length : 0
    },
  },
}

const geminiGeneration = (id: string): number => Number(/^gemini-(\d+)/u.exec(id)?.[1] ?? 0)

function searchRouteFor({ model, credential }: Account): SearchRoute | undefined {
  switch (`${model.provider}\0${credential.type}\0${model.api}`) {
    case 'anthropic\0api_key\0anthropic-messages':
      return ANTHROPIC
    case 'openai\0api_key\0openai-responses':
      return OPENAI
    case 'openai-codex\0oauth\0openai-codex-responses':
      return CODEX
    case 'google\0api_key\0google-generative-ai':
      return geminiGeneration(model.id) >= 3 ? GEMINI : undefined
    default:
      return undefined
  }
}

export { searchRouteFor }
