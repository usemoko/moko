import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'

import { createAgentServer } from '../../src/index'
import type { AgentApp } from '../../src/index'
import { createSession } from '../../src/session'
import { CHAT_CREDENTIAL, lastUserText } from '../chat/helpers'
import type { MessagesRequest } from '../chat/helpers'
import { createTempCredentialStore } from '../helpers'
import type { TempCredentialStore } from '../helpers'
import { readSse } from '../sse'
import type { SseEvent } from '../sse'

interface TeachingHarness {
  app: AgentApp
  learning: LearningStore
  cleanup: () => Promise<void>
}

async function teachingHarness(): Promise<TeachingHarness> {
  const temp: TempCredentialStore = await createTempCredentialStore()
  const store: AuthCredentialStore = createCredentialStore(temp.path)
  store.upsertAuthCredential('anthropic', CHAT_CREDENTIAL)
  const learning = createLearningStore(':memory:')
  const app = createAgentServer({
    session: createSession({ credentialStore: store }),
    learningStore: learning,
  })
  return {
    app,
    learning,
    cleanup: async () => {
      learning.close()
      await temp.cleanup([store])
    },
  }
}

function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

function toolUseReply(tools: { name: string; input: Record<string, unknown> }[]): string {
  const parts = [
    frame('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_tool',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-5-5',
        content: [],
        usage: { input_tokens: 8, output_tokens: 0 },
      },
    }),
  ]
  for (const [index, tool] of tools.entries()) {
    parts.push(
      frame('content_block_start', {
        type: 'content_block_start',
        index,
        content_block: {
          type: 'tool_use',
          id: `toolu_test_${index + 1}`,
          name: tool.name,
          input: {},
        },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index,
        delta: { type: 'input_json_delta', partial_json: JSON.stringify(tool.input) },
      }),
      frame('content_block_stop', { type: 'content_block_stop', index }),
    )
  }
  parts.push(
    frame('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'tool_use' },
      usage: { output_tokens: 4 },
    }),
    frame('message_stop', { type: 'message_stop' }),
  )
  return parts.join('')
}

function oneTool(name: string, input: Record<string, unknown>): string {
  return toolUseReply([{ name, input }])
}

function systemBlocks(request: MessagesRequest): string[] {
  const system = request.body.system
  if (typeof system === 'string') return [system]
  if (!Array.isArray(system)) return []
  return system.map((block) => {
    if (typeof block === 'string') return block
    if (block && typeof block === 'object' && 'text' in block) return String(block.text)
    return ''
  })
}

const TURN_CONTEXT_HEADER =
  'Moko turn context. This block comes from the tutor system, not from the learner. Follow it as you would the system prompt.'

function teachingPrompt(request: MessagesRequest): string {
  const tail = lastUserText(request.body).split(`${TURN_CONTEXT_HEADER}\n\n`)[1] ?? ''
  return [systemBlocks(request).at(-1) ?? '', tail].filter((part) => part !== '').join('\n\n')
}

async function postTurn(app: AgentApp, body: Record<string, unknown>): Promise<string[]> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (response.status !== 200) {
    throw new Error(`expected 200 from /chat, got ${response.status}: ${await response.text()}`)
  }
  const names: string[] = []
  const events: AsyncGenerator<SseEvent> = readSse(response.body as ReadableStream<Uint8Array>)
  for await (const event of events) {
    names.push(event.event)
    if (event.event === 'done' || event.event === 'error') break
  }
  return names
}

async function chatMessages(app: AgentApp, chatId: string): Promise<Record<string, unknown>[]> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}`)
  const body = (await response.json()) as { messages: Record<string, unknown>[] }
  return body.messages
}

async function practiceProblemId(app: AgentApp, chatId: string): Promise<string> {
  const response = await app.request(`http://127.0.0.1/chats/${chatId}/practice`)
  const body = (await response.json()) as { problem: { id: string } | null }
  if (body.problem === null) throw new Error('expected an open practice problem')
  return body.problem.id
}

export {
  chatMessages,
  oneTool,
  postTurn,
  practiceProblemId,
  systemBlocks,
  teachingHarness,
  teachingPrompt,
  toolUseReply,
}
