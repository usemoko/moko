import { randomUUID } from 'node:crypto'

import type { CodeNote, CodeVersion } from '@moko/agent-contract'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { AgentApp } from '../src/index'
import { lastUserText, sseResponse } from './chat/helpers'
import { harness } from './grounded-turns-harness'
import { collect, mockSequence, toolReply } from './kimi-turn-helpers'
import { kimiChatReply } from './kimi/helpers'
import { expectSseOk, readSse } from './sse'
import type { SseEvent } from './sse'

afterEach(() => {
  vi.unstubAllGlobals()
})

const CODE = [
  'def two_sum(nums, target):',
  '    for i in range(len(nums)):',
  '        for j in range(len(nums)):',
  '            if nums[i] + nums[j] == target:',
  '                return [i, j]',
  '',
].join('\n')

async function sendCode(
  app: AgentApp,
  chatId: string,
  code = CODE,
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

function reservedId(request: Record<string, unknown> | undefined): string {
  const match = /codeVersionId "([0-9a-f-]{36})"/u.exec(systemPrompt(request))
  if (match === null) throw new Error('expected the latest codeVersionId in the prompt')
  return match[1]!
}

function systemPrompt(request: Record<string, unknown> | undefined): string {
  const messages = (request?.messages ?? []) as { role: string; content: unknown }[]
  const system = messages.find((message) => message.role === 'system')
  return [system === undefined ? '' : String(system.content), lastUserText(request)].join('\n\n')
}

function toolNames(request: Record<string, unknown> | undefined): string[] {
  const tools = (request?.tools ?? []) as { function?: { name?: string } }[]
  return tools.map((tool) => tool.function?.name ?? '')
}

function toolResults(request: Record<string, unknown> | undefined): string[] {
  const messages = (request?.messages ?? []) as { role: string; content: unknown }[]
  return messages
    .filter((message) => message.role === 'tool')
    .map((message) =>
      typeof message.content === 'string' ? message.content : JSON.stringify(message.content),
    )
}

const MISTAKE = {
  kind: 'mistake',
  fromLine: 3,
  toLine: 4,
  anchorText: 'for j in range(len(nums)):',
  nudge: 'Can i and j ever be the same index here?',
  why: 'The inner loop starts at 0, so an element can pair with itself.',
}
const GOOD = {
  kind: 'good',
  fromLine: 5,
  anchorText: '                return [i, j]',
  nudge: 'Returning early as soon as you find the pair keeps this short.',
  ref: { label: 'Python return', url: 'https://docs.python.org/3/reference/simple_stmts.html' },
}

async function annotate(
  app: AgentApp,
  chatId: string,
  build: (codeVersionId: string) => Record<string, unknown>,
  options: { calls?: number; extra?: Record<string, unknown> } = {},
) {
  const requests: Record<string, unknown>[] = []
  let codeVersionId = ''
  const calls = options.calls ?? 1
  vi.stubGlobal(
    'fetch',
    vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      if (JSON.stringify(body.tools ?? []).includes('propose_teaching_policy')) {
        return sseResponse(kimiChatReply('{}'))
      }
      requests.push(body)
      if (requests.length === 1 && toolNames(body).includes('annotate_code')) {
        codeVersionId = reservedId(body)
      }
      return sseResponse(
        requests.length <= calls
          ? toolReply('annotate_code', build(codeVersionId))
          : kimiChatReply('Have a look at [①].'),
      )
    }),
  )
  const events = await sendCode(app, chatId, CODE, options.extra)
  return { events, requests, codeVersionId }
}

describe('annotate_code during a turn', () => {
  it('stores the notes and emits code-notes before done', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const { events, codeVersionId } = await annotate(app, chat.id, (id) => ({
      codeVersionId: id,
      notes: [MISTAKE, GOOD],
    }))

    expect(events.map((event) => event.event).slice(-2)).toEqual(['code-notes', 'done'])
    const payload = JSON.parse(events.at(-2)!.data) as Record<string, unknown>
    expect(payload).toMatchObject({
      codeVersionId,
      version: 1,
      notes: [
        { kind: 'mistake', fromLine: 3, toLine: 4, nudge: MISTAKE.nudge, why: MISTAKE.why },
        { kind: 'good', fromLine: 5, toLine: 5, ref: GOOD.ref },
      ],
    })

    const response = await app.request(
      `http://127.0.0.1/chats/${chat.id}/code-versions/${codeVersionId}`,
    )
    expect(response.status).toBe(200)
    const version = (await response.json()) as CodeVersion
    expect(version.notes).toEqual((payload as { notes: unknown }).notes)
  })
})

describe('annotate_code validation', () => {
  const note = (overrides: Record<string, unknown>) => ({ ...MISTAKE, ...overrides })
  const cases: [string, (id: string) => Record<string, unknown>, string][] = [
    [
      'a version id that is not the latest',
      () => ({ codeVersionId: '00000000-0000-4000-8000-000000000000', notes: [MISTAKE] }),
      "Annotate only the learner's latest Code version",
    ],
    ['no notes', (id) => ({ codeVersionId: id, notes: [] }), 'Give 1-5 notes'],
    [
      'more than five notes',
      (id) => ({ codeVersionId: id, notes: Array.from({ length: 6 }, () => MISTAKE) }),
      'Give 1-5 notes',
    ],
    [
      'two good notes',
      (id) => ({ codeVersionId: id, notes: [GOOD, GOOD] }),
      'at most one good note',
    ],
    [
      'out-of-range lines',
      (id) => ({ codeVersionId: id, notes: [note({ toLine: 9 })] }),
      'Note 1: fromLine and toLine must be lines 1-5',
    ],
    [
      'anchor text that does not match fromLine',
      (id) => ({ codeVersionId: id, notes: [note({ anchorText: 'for i in nums:' })] }),
      'Note 1: anchorText must be the text of line 3',
    ],
    [
      'an over-long nudge',
      (id) => ({ codeVersionId: id, notes: [note({ nudge: 'x'.repeat(141) })] }),
      'at most 140 characters',
    ],
    [
      'an over-long why',
      (id) => ({ codeVersionId: id, notes: [note({ why: 'x'.repeat(401) })] }),
      'at most 400 characters',
    ],
    [
      'fenced code',
      (id) => ({
        codeVersionId: id,
        notes: [note({ why: 'Try:\n```python\nfor j in range(i + 1, len(nums)):\n```' })],
      }),
      'never put corrected code in a note',
    ],
    [
      'long inline code',
      (id) => ({
        codeVersionId: id,
        notes: [note({ nudge: 'Use `for j in range(i + 1, len(nums)): pass  # here`' })],
      }),
      'never put corrected code in a note',
    ],
    [
      'a non-https ref',
      (id) => ({
        codeVersionId: id,
        notes: [note({ ref: { label: 'Docs', url: 'http://docs.python.org' } })],
      }),
      'ref needs a label and an https url',
    ],
  ]

  it.each(cases)('refuses %s and stores no notes', async (_name, build, error) => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const { events, requests, codeVersionId } = await annotate(app, chat.id, build)

    expect(toolResults(requests[1]).join('\n')).toContain(error)
    expect(events.map((event) => event.event)).not.toContain('code-notes')
    expect(events.at(-1)?.event).toBe('done')
    expect(learning.codeVersions.read(chat.id, codeVersionId)?.notes).toEqual([])
  })

  it('allows short inline code in a nudge', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const { events } = await annotate(app, chat.id, (id) => ({
      codeVersionId: id,
      notes: [{ ...MISTAKE, nudge: 'Where does `j` start?' }],
    }))
    expect(events.map((event) => event.event)).toContain('code-notes')
  })

  it('gives one retry after a refusal and no more', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    let call = 0
    const { events, requests } = await annotate(
      app,
      chat.id,
      (id) => {
        call += 1
        return call <= 2
          ? { codeVersionId: id, notes: [] }
          : { codeVersionId: id, notes: [MISTAKE] }
      },
      { calls: 3 },
    )
    expect(toolResults(requests[2]).at(-1)).toContain('No more retries')
    expect(toolResults(requests[3]).at(-1)).toContain('No more retries')
    expect(events.map((event) => event.event)).not.toContain('code-notes')
  })

  it('corrects itself on the retry', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    let call = 0
    const { events } = await annotate(
      app,
      chat.id,
      (id) => {
        call += 1
        return { codeVersionId: id, notes: call === 1 ? [MISTAKE, GOOD, GOOD] : [MISTAKE] }
      },
      { calls: 2 },
    )
    const payload = JSON.parse(events.at(-2)!.data) as { notes: unknown[] }
    expect(events.at(-2)?.event).toBe('code-notes')
    expect(payload.notes).toHaveLength(1)
  })
})

describe('when annotate_code is offered', () => {
  it('is offered only with a code send, with guidance at the learner hint setting', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    learning.policy.setOverride(
      { kind: 'chat', id: chat.id },
      { dial: 'hint_start', level: 'nudge' },
    )
    const requests = mockSequence([kimiChatReply('Sure.')])

    await collect(app, chat.id, 'How do I loop over pairs?')
    expect(toolNames(requests[0])).not.toContain('annotate_code')
    expect(systemPrompt(requests[0])).not.toContain('## Code notes')

    await sendCode(app, chat.id)
    expect(toolNames(requests[1])).toContain('annotate_code')
    const prompt = systemPrompt(requests[1])
    expect(prompt).toContain(
      'When offering a hint, start with a nudge: point to what to look at or reconsider without naming the method.',
    )
    expect(prompt).toContain('Most important first')
    expect(prompt).toContain('good (at most one, and it must name the technique')
    expect(prompt).toContain('question (use this whenever you are unsure')
    expect(prompt).toContain('Never write corrected code in a note')
    expect(prompt).toContain('Never claim a note is fixed from the diff alone')
    expect(prompt).toContain('[①]')
    expect(prompt).not.toContain('keep the prose short')
  })

  it('is not offered while a Practice problem is unfinished, and the guidance says notes are off', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const problemId = randomUUID()
    learning.commitTurn(
      chat.id,
      'Please give me a fresh practice problem.',
      { text: 'Two sum', provider: 'kimi', account: 'a@example.com', model: 'k3' },
      [{ kind: 'problem', id: problemId, statement: 'Two sum', solution: 'hidden', tags: [] }],
    )
    learning.practiceAction(chat.id, problemId, { action: 'leave', draft: 'loops?' })
    const requests = mockSequence([kimiChatReply('Want a hint?')])

    const events = await sendCode(app, chat.id)
    expect(events.at(-1)?.event).toBe('done')
    expect(toolNames(requests[0])).not.toContain('annotate_code')
    expect(systemPrompt(requests[0])).toContain(
      'Code notes are off while a practice problem is open; offer a hint instead.',
    )
  })

  it('stores no notes when the turn fails', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const requests: Record<string, unknown>[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        if (JSON.stringify(body.tools ?? []).includes('propose_teaching_policy')) {
          return sseResponse(kimiChatReply('{}'))
        }
        requests.push(body)
        return sseResponse(
          requests.length === 1
            ? toolReply('annotate_code', { codeVersionId: reservedId(body), notes: [MISTAKE] })
            : kimiChatReply(''),
        )
      }),
    )
    const events = await sendCode(app, chat.id)
    expect(events.at(-1)?.event).toBe('error')
    expect(events.map((event) => event.event)).not.toContain('code-notes')
    expect(learning.codeVersions.latest(chat.id)).toBeUndefined()
  })
})

describe('feedback on earlier notes', () => {
  it('shows the model which notes the learner dismissed and which lines changed', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const { events } = await annotate(app, chat.id, (id) => ({
      codeVersionId: id,
      notes: [MISTAKE, GOOD],
    }))
    const [mistake, good] = (JSON.parse(events.at(-2)!.data) as { notes: CodeNote[] }).notes
    const requests = mockSequence([kimiChatReply('Better.')])

    const revised = CODE.replace('for j in range(len(nums)):', 'for j in range(i + 1, len(nums)):')
    await sendCode(app, chat.id, revised, {
      codeFeedback: { dismissedNoteIds: [good!.id] },
    })
    const prompt = systemPrompt(requests[0])
    expect(prompt).toContain('Your Code notes on v1:')
    expect(prompt).toContain(
      `- ① ${mistake!.id} (mistake, lines 3-4): ${MISTAKE.nudge} [its lines changed in v2]`,
    )
    expect(prompt).toContain(
      `- ② ${good!.id} (good, line 5): ${GOOD.nudge} [the learner dismissed it]`,
    )
    expect(prompt).toContain('is not proof it is fixed')
  })

  it('counts a line inserted inside a note as changing it', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const { events } = await annotate(app, chat.id, (id) => ({
      codeVersionId: id,
      notes: [MISTAKE, GOOD],
    }))
    const [mistake, good] = (JSON.parse(events.at(-2)!.data) as { notes: CodeNote[] }).notes
    const requests = mockSequence([kimiChatReply('Better.')])

    const revised = CODE.replace(
      '        for j in range(len(nums)):\n',
      '        for j in range(len(nums)):\n            if i == j: continue\n',
    )
    await sendCode(app, chat.id, revised)
    const prompt = systemPrompt(requests[0])
    expect(prompt).toContain(
      `- ① ${mistake!.id} (mistake, lines 3-4): ${MISTAKE.nudge} [its lines changed in v2]`,
    )
    expect(prompt).toContain(`- ② ${good!.id} (good, line 5): ${GOOD.nudge}\n`)
  })
})

describe('dismissed notes', () => {
  it('stays dismissed: the version returns it dismissed and the next code send still says so', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const { events, codeVersionId } = await annotate(app, chat.id, (id) => ({
      codeVersionId: id,
      notes: [MISTAKE, GOOD],
    }))
    const [mistake, good] = (JSON.parse(events.at(-2)!.data) as { notes: CodeNote[] }).notes
    const requests = mockSequence([kimiChatReply('Noted.'), kimiChatReply('Better.')])

    await collect(app, chat.id, 'Thanks', { codeFeedback: { dismissedNoteIds: [good!.id] } })
    const response = await app.request(
      `http://127.0.0.1/chats/${chat.id}/code-versions/${codeVersionId}`,
    )
    const version = (await response.json()) as CodeVersion
    expect(version.notes.map((note) => note.dismissed ?? false)).toEqual([false, true])

    await sendCode(app, chat.id, CODE.replace('[i, j]', '[j, i]'))
    const prompt = systemPrompt(requests[1])
    expect(prompt).toContain(
      `- ② ${good!.id} (good, line 5): ${GOOD.nudge} [the learner dismissed it`,
    )
    expect(prompt).toContain(`- ① ${mistake!.id} (mistake, lines 3-4): ${MISTAKE.nudge}\n`)
  })

  it('ignores dismissed ids that belong to another chat', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const other = learning.createChat()
    const { events, codeVersionId } = await annotate(app, chat.id, (id) => ({
      codeVersionId: id,
      notes: [MISTAKE],
    }))
    const [mistake] = (JSON.parse(events.at(-2)!.data) as { notes: CodeNote[] }).notes
    mockSequence([kimiChatReply('Hi.')])
    await collect(app, other.id, 'Hello', { codeFeedback: { dismissedNoteIds: [mistake!.id] } })
    expect(learning.codeVersions.read(chat.id, codeVersionId)?.notes[0]?.dismissed).toBeUndefined()
  })
})

describe('earlier notes on turns without code', () => {
  it('lists the notes by number for follow-ups, without ids or the review rules', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const { events } = await annotate(app, chat.id, (id) => ({
      codeVersionId: id,
      notes: [MISTAKE, GOOD],
    }))
    const [mistake] = (JSON.parse(events.at(-2)!.data) as { notes: CodeNote[] }).notes
    const requests = mockSequence([kimiChatReply('It can pair with itself.')])

    await collect(app, chat.id, 'About note ① on line 3: why?')
    const prompt = systemPrompt(requests[0])
    expect(prompt).toContain(`① (mistake, lines 3-4): ${MISTAKE.nudge}`)
    expect(prompt).not.toContain(mistake!.id)
    expect(prompt).not.toContain('is not proof it is fixed')
  })
})

describe('Code notes are not learning evidence', () => {
  it('leaves Scope state, Independence and Focus inputs unchanged after notes', async () => {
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

    const { events } = await annotate(app, chat.id, (id) => ({
      codeVersionId: id,
      notes: [MISTAKE, GOOD],
    }))
    expect(events.map((event) => event.event)).toContain('code-notes')

    expect(evidence()).toEqual(before)
  })
})
