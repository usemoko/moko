import type { TagChangeResult, TeachingPolicyView } from '@moko/agent-contract/teaching-policy'

import type { AgentApp } from '../../src/index'
import { readSse } from '../sse'

interface JsonResult<T> {
  status: number
  body: T
}

async function jsonRequest<T>(
  app: AgentApp,
  path: string,
  init: { method: string; body?: unknown } = { method: 'GET' },
): Promise<JsonResult<T>> {
  const response = await app.request(`http://127.0.0.1${path}`, {
    method: init.method,
    ...(init.body !== undefined
      ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) }
      : {}),
  })
  return { status: response.status, body: (await response.json()) as T }
}

function getPolicy(app: AgentApp, scopePath: string): Promise<JsonResult<TeachingPolicyView>> {
  return jsonRequest(app, `${scopePath}/policy`)
}

function setOverride(
  app: AgentApp,
  scopePath: string,
  body: { dial: string; level: string; tag?: string },
): Promise<JsonResult<TeachingPolicyView>> {
  return jsonRequest(app, `${scopePath}/policy/overrides`, { method: 'PUT', body })
}

function removeOverride(
  app: AgentApp,
  scopePath: string,
  dial: string,
  tag?: string,
): Promise<JsonResult<TeachingPolicyView>> {
  const query = tag === undefined ? '' : `?tag=${encodeURIComponent(tag)}`
  return jsonRequest(app, `${scopePath}/policy/overrides/${dial}${query}`, { method: 'DELETE' })
}

function renameTag(
  app: AgentApp,
  scopePath: string,
  body: { from: string; to: string },
): Promise<JsonResult<TagChangeResult>> {
  return jsonRequest(app, `${scopePath}/policy/tags/rename`, { method: 'POST', body })
}

function mergeTags(
  app: AgentApp,
  scopePath: string,
  body: { from: string; into: string },
): Promise<JsonResult<TagChangeResult>> {
  return jsonRequest(app, `${scopePath}/policy/tags/merge`, { method: 'POST', body })
}

function undoNote(
  app: AgentApp,
  chatId: string,
  noteId: string,
): Promise<JsonResult<Record<string, unknown>>> {
  return jsonRequest(app, `/chats/${chatId}/notes/${noteId}/undo`, { method: 'POST' })
}

function chooseNoteScope(
  app: AgentApp,
  chatId: string,
  noteId: string,
  scope: string,
): Promise<JsonResult<Record<string, unknown>>> {
  return jsonRequest(app, `/chats/${chatId}/notes/${noteId}/scope`, {
    method: 'POST',
    body: { scope },
  })
}

function effectiveLevels(view: TeachingPolicyView): Record<string, string> {
  return Object.fromEntries(view.dials.map(({ dial, level }) => [dial, level]))
}

function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

function textThenTools(
  text: string,
  tools: { name: string; input: Record<string, unknown> }[],
): string {
  const parts = [
    frame('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_note',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-5-5',
        content: [],
        usage: { input_tokens: 8, output_tokens: 0 },
      },
    }),
    frame('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    }),
    frame('content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text },
    }),
    frame('content_block_stop', { type: 'content_block_stop', index: 0 }),
  ]
  for (const [offset, tool] of tools.entries()) {
    const index = offset + 1
    parts.push(
      frame('content_block_start', {
        type: 'content_block_start',
        index,
        content_block: { type: 'tool_use', id: `toolu_note_${index}`, name: tool.name, input: {} },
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
      delta: { stop_reason: tools.length > 0 ? 'tool_use' : 'end_turn' },
      usage: { output_tokens: 4 },
    }),
    frame('message_stop', { type: 'message_stop' }),
  )
  return parts.join('')
}

interface TurnFrame {
  event: string
  data: Record<string, unknown>
}

async function turnFrames(app: AgentApp, body: Record<string, unknown>): Promise<TurnFrame[]> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (response.status !== 200) {
    throw new Error(`expected 200 from /chat, got ${response.status}: ${await response.text()}`)
  }
  const frames: TurnFrame[] = []
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    frames.push({ event: event.event, data: JSON.parse(event.data) as Record<string, unknown> })
    if (event.event === 'done' || event.event === 'error') break
  }
  return frames
}

export {
  chooseNoteScope,
  effectiveLevels,
  textThenTools,
  turnFrames,
  getPolicy,
  jsonRequest,
  mergeTags,
  removeOverride,
  renameTag,
  setOverride,
  undoNote,
}
export type { JsonResult, TurnFrame }
