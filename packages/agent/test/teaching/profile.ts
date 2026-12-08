import type { AgentApp } from '../../src/index'
import { readSse } from '../sse'
import type { SseEvent } from '../sse'

interface ProfileEntryJson {
  id: string
  kind: 'stated' | 'observed'
  text: string
  state: 'active' | 'tentative' | 'stale'
  confidence?: 'tentative' | 'supported'
  category?: 'background' | 'preference' | 'interest'
  dialLink?: { dial: string; level: string }
  evidence: Record<string, unknown>[]
  mergedFrom?: { id: string; kind: string; text: string }[]
  createdAt: number
  freshAt: number
}

interface ProfileJson {
  paused: boolean
  entries: ProfileEntryJson[]
  statedCap: number
  observedCap: number
  pruneRequired: boolean
}

async function send(
  app: AgentApp,
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  return app.request(`http://127.0.0.1${path}`, {
    method,
    ...(body !== undefined
      ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
}

async function readProfile(app: AgentApp): Promise<ProfileJson> {
  const response = await send(app, 'GET', '/profile')
  if (response.status !== 200) throw new Error(`GET /profile ${response.status}`)
  return (await response.json()) as ProfileJson
}

async function addStated(
  app: AgentApp,
  text: string,
  dialLink?: { dial: string; level: string },
  category?: ProfileEntryJson['category'],
): Promise<ProfileEntryJson> {
  const response = await send(app, 'POST', '/profile/entries', {
    text,
    ...(category !== undefined ? { category } : {}),
    ...(dialLink !== undefined ? { dialLink } : {}),
  })
  if (response.status !== 201) {
    throw new Error(`POST /profile/entries ${response.status}: ${await response.text()}`)
  }
  return (await response.json()) as ProfileEntryJson
}

function entryByText(profile: ProfileJson, text: string): ProfileEntryJson | undefined {
  return profile.entries.find((entry) => entry.text === text)
}

function profileSection(prompt: string): string {
  const start = prompt.indexOf('Learner profile')
  if (start < 0) return ''
  const end = prompt.indexOf('\n\n', start)
  return end < 0 ? prompt.slice(start) : prompt.slice(start, end)
}

function frame(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

function replyWithNotes(text: string, notes: Record<string, unknown>[]): string {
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
  for (const [i, note] of notes.entries()) {
    const index = i + 1
    parts.push(
      frame('content_block_start', {
        type: 'content_block_start',
        index,
        content_block: {
          type: 'tool_use',
          id: `toolu_note_${index}`,
          name: 'record_teaching_note',
          input: {},
        },
      }),
      frame('content_block_delta', {
        type: 'content_block_delta',
        index,
        delta: { type: 'input_json_delta', partial_json: JSON.stringify(note) },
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

function replyWithNote(text: string, note: Record<string, unknown>): string {
  return replyWithNotes(text, [note])
}

async function turnEvents(app: AgentApp, body: Record<string, unknown>): Promise<SseEvent[]> {
  const response = await send(app, 'POST', '/chat', body)
  if (response.status !== 200) {
    throw new Error(`expected 200 from /chat, got ${response.status}: ${await response.text()}`)
  }
  const events: SseEvent[] = []
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    events.push(event)
    if (event.event === 'done' || event.event === 'error') break
  }
  return events
}

function notedFrame(events: readonly SseEvent[]): Record<string, unknown> | undefined {
  const event = events.find(({ event: name }) => name === 'noted')
  return event === undefined ? undefined : (JSON.parse(event.data) as Record<string, unknown>)
}

export {
  notedFrame,
  replyWithNote,
  replyWithNotes,
  turnEvents,
  addStated,
  entryByText,
  profileSection,
  readProfile,
  send,
}
export type { ProfileEntryJson, ProfileJson }
