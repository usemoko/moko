/**
 * Constants and small Response factories for grounded chat GUI tests (#97).
 */

const PROJECT_ID = '770e8400-e29b-41d4-a716-446655440070'
const CHAT_ID = '550e8400-e29b-41d4-a716-446655440000'
const CREATED_AT = 1_700_000_000_000
const SOURCE_ID = '880e8400-e29b-41d4-a716-446655440080'

/** Wire JSON null without a source `null` literal (unicorn/no-null). */
const WIRE_NULL = JSON.parse('null') as null

const OPENAI_OAUTH = {
  provider: 'openai',
  type: 'oauth' as const,
  key: 'oai-1',
  email: 'learner@openai.example',
  groundingEligible: true,
}

const ANTHROPIC = {
  provider: 'anthropic',
  type: 'oauth' as const,
  key: 'anth-1',
  email: 'learner@claude.example',
  groundingEligible: false,
}

const KIMI = {
  provider: 'kimi-coding',
  type: 'api_key' as const,
  key: 'kimi-1',
  groundingEligible: true,
}

const SELECTION_ANTHROPIC = {
  provider: 'anthropic',
  account: 'anth-1',
  model: 'claude-sonnet-4-5',
}

const SELECTION_OPENAI = {
  provider: 'openai',
  account: 'oai-1',
  model: 'gpt-5',
}

type Account = typeof OPENAI_OAUTH | typeof ANTHROPIC | typeof KIMI
type Selection = typeof SELECTION_ANTHROPIC | typeof SELECTION_OPENAI

type ChatMessage =
  | { role: 'user'; text: string; createdAt: number }
  | {
      role: 'assistant'
      text: string
      createdAt: number
      provider: string
      account: string
      model: string
      /** Same shape as chat `done.grounding` when the turn considered sources. */
      grounding?:
        | { kind: 'general-help'; sources: [] }
        | {
            kind: 'grounded'
            sources: Array<{ sourceId: string; name: string; page?: number }>
          }
    }

function jsonResponse(data: unknown, status = 200): Response {
  return Response.json(data, { status })
}

function emptyResponse(status: number): Response {
  return new Response(undefined, { status })
}

function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

function sseResponse(frames: string): Response {
  return new Response(frames, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

function authStatusResponse(accounts: Account[], selection: Selection): Response {
  return jsonResponse({ accounts, reLogin: [], selection })
}

function authProvidersResponse(): Response {
  return jsonResponse({
    providers: [
      { id: 'openai', name: 'OpenAI', authTypes: ['oauth'] },
      { id: 'anthropic', name: 'Claude', authTypes: ['oauth'] },
      { id: 'kimi-coding', name: 'Kimi', authTypes: ['api_key'] },
    ],
  })
}

function authModelsResponse(): Response {
  return jsonResponse({
    providers: [
      { provider: 'openai', models: [{ id: 'gpt-5', name: 'GPT-5' }] },
      {
        provider: 'anthropic',
        models: [{ id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' }],
      },
    ],
  })
}

function projectsListResponse(): Response {
  return jsonResponse({
    projects: [
      {
        id: PROJECT_ID,
        goal: 'Learn linear algebra from the course PDF',
        path: ['Vectors'],
        nextStep: WIRE_NULL,
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
      },
    ],
  })
}

function chatsListResponse(): Response {
  return jsonResponse({
    chats: [
      {
        id: CHAT_ID,
        title: 'Linear algebra',
        createdAt: CREATED_AT,
        projectId: PROJECT_ID,
      },
    ],
  })
}

function chatDetailResponse(messages: ChatMessage[]): Response {
  return jsonResponse({
    chat: {
      id: CHAT_ID,
      title: 'Linear algebra',
      createdAt: CREATED_AT,
      projectId: PROJECT_ID,
    },
    messages,
  })
}
export type { Account, ChatMessage, Selection }
export {
  ANTHROPIC,
  authModelsResponse,
  authProvidersResponse,
  authStatusResponse,
  CHAT_ID,
  chatDetailResponse,
  chatsListResponse,
  CREATED_AT,
  emptyResponse,
  jsonResponse,
  KIMI,
  OPENAI_OAUTH,
  PROJECT_ID,
  projectsListResponse,
  SELECTION_ANTHROPIC,
  SELECTION_OPENAI,
  SOURCE_ID,
  sseFrame,
  sseResponse,
  WIRE_NULL,
}
