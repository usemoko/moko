import type { ChatDetail, CodeVersion } from '@moko/agent-contract'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { harness } from './grounded-turns-harness'
import { collect, mockSequence } from './kimi-turn-helpers'
import { kimiChatReply } from './kimi/helpers'
import { expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

afterEach(() => {
  vi.unstubAllGlobals()
})

const FIRST = 'def two_sum(nums, target):\n    for i in nums:\n        pass\n'
const SECOND =
  'def two_sum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        pass\n'

async function sendCode(
  app: AgentApp,
  chatId: string,
  code: string,
  extra: Record<string, unknown> = {},
): Promise<SseEvent[]> {
  const response = await app.request('http://127.0.0.1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chatId,
      text: 'Is this right?',
      attachments: [{ kind: 'code', name: 'two_sum.py', language: 'python', text: code }],
      ...extra,
    }),
  })
  expectSseOk(response)
  const events: SseEvent[] = []
  for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
    events.push(event)
    if (event.event === 'done' || event.event === 'error') break
  }
  return events
}

function lastUserContent(request: Record<string, unknown>): string {
  const messages = request.messages as { role: string; content: unknown }[]
  const user = messages.filter((message) => message.role === 'user').at(-1)
  return typeof user?.content === 'string' ? user.content : JSON.stringify(user?.content)
}

function codeAttachments(detail: ChatDetail) {
  return detail.messages.flatMap((message) =>
    message.role === 'user'
      ? (message.attachments ?? []).filter((attachment) => attachment.kind === 'code')
      : [],
  )
}

describe('Code versions during a turn', () => {
  it('numbers each code send per chat and shows the model line-numbered code and a diff', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const requests = mockSequence([kimiChatReply('Looks like a start.')])

    const first = await sendCode(app, chat.id, FIRST)
    expect(first.at(-1)?.event).toBe('done')
    const firstSeen = lastUserContent(requests.at(-1)!)
    expect(firstSeen).toContain(
      '<code_version version="1" language="python" name="two_sum.py">\n1 | def two_sum(nums, target):\n2 |     for i in nums:\n3 |         pass\n</code_version>',
    )
    expect(firstSeen).not.toContain('<code_diff')

    await sendCode(app, chat.id, SECOND, { codeFeedback: { dismissedNoteIds: [] } })
    const secondSeen = lastUserContent(requests.at(-1)!)
    expect(secondSeen).toContain('<code_version version="2" language="python" name="two_sum.py">')
    expect(secondSeen).toContain('<code_diff from="1" to="2">')
    expect(secondSeen).toContain('-    for i in nums:')
    expect(secondSeen).toContain('+    seen = {}')
    expect(secondSeen).toContain('+    for i, n in enumerate(nums):')

    const stored = codeAttachments(learning.readChat(chat.id)!)
    expect(stored.map((attachment) => attachment.version)).toEqual([1, 2])
  })
})

describe('Code versions over HTTP', () => {
  it('returns a sent version with its text and notes, and 404 for another chat', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const other = learning.createChat()
    mockSequence([kimiChatReply('Looks like a start.')])
    await sendCode(app, chat.id, FIRST)
    const [sent] = codeAttachments(learning.readChat(chat.id)!)
    if (sent?.kind !== 'code') throw new Error('expected a code attachment')

    const response = await app.request(
      `http://127.0.0.1/chats/${chat.id}/code-versions/${sent.codeVersionId}`,
    )
    expect(response.status).toBe(200)
    expect((await response.json()) as CodeVersion).toMatchObject({
      id: sent.codeVersionId,
      chatId: chat.id,
      version: 1,
      name: 'two_sum.py',
      language: 'python',
      text: FIRST,
      notes: [],
    })

    const elsewhere = await app.request(
      `http://127.0.0.1/chats/${other.id}/code-versions/${sent.codeVersionId}`,
    )
    expect(elsewhere.status).toBe(404)
  })

  it('removes the versions with the chat and keeps them when the chat moves', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Algorithms',
      goal: 'Practise array problems',
      path: [],
      nextStep: null,
    })
    const chat = learning.createChat()
    mockSequence([kimiChatReply('Looks like a start.')])
    await sendCode(app, chat.id, FIRST)
    const [sent] = codeAttachments(learning.readChat(chat.id)!)
    if (sent?.kind !== 'code') throw new Error('expected a code attachment')
    const url = `http://127.0.0.1/chats/${chat.id}/code-versions/${sent.codeVersionId}`

    const moved = await app.request(`http://127.0.0.1/chats/${chat.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: project.id }),
    })
    expect(moved.status).toBe(200)
    expect((await app.request(url)).status).toBe(200)

    const deleted = await app.request(`http://127.0.0.1/chats/${chat.id}`, { method: 'DELETE' })
    expect(deleted.status).toBe(204)
    expect((await app.request(url)).status).toBe(404)
  })
})

describe('Code versions are not learning evidence', () => {
  it('leaves Scope state, Independence and Focus inputs unchanged after code sends', async () => {
    const { app, learning } = await harness('kimi')
    const project = learning.createProject({
      title: 'Algorithms',
      goal: 'Practise array problems',
      path: [],
      nextStep: null,
    })
    const chat = learning.createChat(project.id)
    mockSequence([kimiChatReply('Try writing it yourself.')])
    await collect(app, chat.id, 'How do I find two numbers that add up to a target?')

    const evidence = () => {
      const input = learning.focus.modelInputProject(project.id)!
      const { recentMessages: _messages, ...focusEvidence } = JSON.parse(input.evidence) as Record<
        string,
        unknown
      >
      return {
        scope: learning.scopeState(chat.id),
        independence: learning.independence(project.id),
        focus: { ...focusEvidence, required: input.required, attempts: [...input.attempts] },
      }
    }
    const before = evidence()

    await sendCode(app, chat.id, FIRST)
    await sendCode(app, chat.id, SECOND)

    expect(evidence()).toEqual(before)
  })
})
