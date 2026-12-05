import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const firstChat = '11111111-1111-4111-8111-111111111111'
const secondChat = '22222222-2222-4222-8222-222222222222'

const code = Array.from(
  { length: 24 },
  (_, line) => `const value${line} = compute(${line}, 'a fairly long argument string')`,
).join('\n')

const diagram = [
  'graph TD',
  ...Array.from({ length: 10 }, (_, n) => `  N${n}[Step ${n}] --> N${n + 1}[Step ${n + 1}]`),
].join('\n')

function answer(turn: number): string {
  return [
    `## Answer ${turn}`,
    'A long paragraph that explains the idea in detail. '.repeat(12),
    '```ts',
    code,
    '```',
    ...(turn % 3 === 0 ? ['```mermaid', diagram, '```'] : []),
    '- first point\n- second point\n- third point',
  ].join('\n\n')
}

function messages(prefix: string) {
  return Array.from({ length: 12 }, (_, turn) => [
    { role: 'user', text: `${prefix} question ${turn}`, createdAt: turn * 2 + 1 },
    {
      role: 'assistant',
      text: answer(turn),
      createdAt: turn * 2 + 2,
      provider: 'anthropic',
      account: 'a',
      model: 'm0',
    },
  ]).flat()
}

const chats = [
  { id: firstChat, title: 'First chat', createdAt: 2 },
  { id: secondChat, title: 'Second chat', createdAt: 1 },
]

const longCode = Array.from({ length: 60 }, (_, line) => `step(${line})`).join('\n')

const turns = [
  { question: 'Short follow-up one', reply: 'A short reply.' },
  {
    question: 'Long follow-up two',
    reply: ['A long reply. '.repeat(60), '```ts', longCode, '```', 'Closing thought.'].join('\n\n'),
  },
  { question: 'Short follow-up three', reply: 'Another short reply with **bold** text.' },
  {
    question: 'Long follow-up four',
    reply: [
      'Diagram below. '.repeat(30),
      '```mermaid',
      diagram,
      '```',
      'More text. '.repeat(80),
    ].join('\n\n'),
  },
  { question: 'Medium follow-up five', reply: 'A medium reply. '.repeat(40) },
]

const completed: { question: string; reply: string }[] = []

function firstChatMessages() {
  return [
    ...messages('First'),
    ...completed.flatMap(({ question, reply }, index) => [
      { role: 'user', text: question, createdAt: 100 + index * 2 },
      {
        role: 'assistant',
        text: reply,
        createdAt: 101 + index * 2,
        provider: 'anthropic',
        account: 'a',
        model: 'm0',
      },
    ]),
  ]
}

const responses = new Map<string, object | (() => object)>([
  [
    '/auth/status',
    {
      accounts: [{ provider: 'anthropic', type: 'oauth', key: 'a', email: 'learner@example.test' }],
      reLogin: [],
      selection: { provider: 'anthropic', account: 'a', model: 'm0' },
    },
  ],
  ['/auth/providers', { providers: [] }],
  [
    '/auth/models',
    { providers: [{ provider: 'anthropic', models: [{ id: 'm0', name: 'Claude Sonnet' }] }] },
  ],
  ['/projects', { projects: [] }],
  ['/chats', { chats }],
  [`/chats/${firstChat}`, () => ({ chat: chats[0], messages: firstChatMessages() })],
  [`/chats/${secondChat}`, { chat: chats[1], messages: messages('Second') }],
])

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000)
  completed.length = 0
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, '__TAURI_INTERNALS__', {
      value: {
        invoke: () => Promise.resolve({ url: 'http://127.0.0.1:8788', token: 'test-fixture' }),
      },
    })
    const streams: ReadableStreamDefaultController<Uint8Array>[] = []
    const encoder = new TextEncoder()
    const send = (event: string, data: object): void => {
      streams.at(-1)?.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
    }
    Object.assign(globalThis, {
      chatStream: {
        count: () => streams.length,
        delta: (text: string) => send('delta', { text }),
        done: (text: string) => {
          send('done', { text, provider: 'anthropic', account: 'a', model: 'm0' })
          streams.at(-1)?.close()
        },
      },
    })
    const realFetch = globalThis.fetch.bind(globalThis)
    globalThis.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
      if (method === 'POST' && new URL(url).pathname === '/chat') {
        const body = new ReadableStream<Uint8Array>({
          start: (controller) => {
            streams.push(controller)
          },
        })
        return Promise.resolve(
          new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
        )
      }
      return realFetch(input, init)
    }
  })
  await page.route('http://127.0.0.1:8788/**', async (route) => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
    }
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers })
      return
    }
    const response = responses.get(new URL(request.url()).pathname)
    const json = typeof response === 'function' ? response() : response
    await route.fulfill({ status: json ? 200 : 404, headers, json: json ?? {} })
  })
})

function viewport(page: Page) {
  return page.getByRole('region', { name: 'Messages' })
}

async function expectSettledAtEnd(page: Page, latest: string) {
  await expect(page.getByText(latest)).toBeAttached()
  await expect(viewport(page).locator('figure svg').first()).toBeAttached({ timeout: 45_000 })
  await expect(viewport(page).getByText('Rendering diagram…')).toHaveCount(0, { timeout: 45_000 })
  await expect
    .poll(
      async () => {
        const first = await viewport(page).evaluate(
          (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
        )
        await page.waitForTimeout(400)
        const second = await viewport(page).evaluate(
          (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
        )
        return Math.max(first, second)
      },
      { timeout: 10_000 },
    )
    .toBeLessThanOrEqual(1)
}

test('opens a long chat scrolled fully to its latest message', async ({ page }) => {
  await page.goto(`/chat/${firstChat}`)
  await expectSettledAtEnd(page, 'First question 11')
})

test('opens another chat scrolled fully to its latest message', async ({ page }) => {
  await page.goto(`/chat/${firstChat}`)
  await expectSettledAtEnd(page, 'First question 11')
  await page.getByRole('button', { name: 'Second chat', exact: true }).click()
  await expectSettledAtEnd(page, 'Second question 11')
})

function messageTop(page: Page, text: string) {
  return viewport(page)
    .locator('[data-message-id]', { hasText: text })
    .evaluate((element) => {
      const scroller = element.closest('[data-slot="message-scroller-viewport"]')!
      return element.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    })
}

function scrollTop(page: Page) {
  return viewport(page).evaluate((element) => element.scrollTop)
}

async function settledScroll(page: Page, text: string) {
  let previous = { top: Number.NaN, scroll: Number.NaN }
  await expect
    .poll(
      async () => {
        await page.waitForTimeout(300)
        const next = { top: await messageTop(page, text), scroll: await scrollTop(page) }
        const stable =
          Math.abs(next.top - previous.top) <= 1 && Math.abs(next.scroll - previous.scroll) <= 1
        previous = next
        return stable
      },
      { timeout: 20_000 },
    )
    .toBe(true)
  return previous
}

function chunks(text: string): string[] {
  const size = Math.ceil(text.length / 4)
  return Array.from({ length: 4 }, (_, index) => text.slice(index * size, (index + 1) * size))
}

test('keeps each sent message in place when its reply finishes', async ({ page }) => {
  await page.goto(`/chat/${firstChat}`)
  await expectSettledAtEnd(page, 'First question 11')
  const composer = page.getByRole('textbox', { name: 'Message' })

  for (const [index, turn] of turns.entries()) {
    await composer.fill(turn.question)
    await composer.press('Enter')
    await expect
      .poll(() => page.evaluate(() => (globalThis as any).chatStream.count()))
      .toBe(index + 1)
    for (const chunk of chunks(turn.reply)) {
      await page.evaluate((text) => (globalThis as any).chatStream.delta(text), chunk)
      await page.waitForTimeout(100)
    }
    const streamed = await settledScroll(page, turn.question)
    expect(streamed.top).toBeLessThan(100)

    completed.push(turn)
    await page.evaluate((text) => (globalThis as any).chatStream.done(text), turn.reply)
    await expect(viewport(page).getByLabel('Assistant is typing')).toHaveCount(0)
    await expect(composer).toBeEnabled()
    const finished = await settledScroll(page, turn.question)

    expect(Math.abs(finished.scroll - streamed.scroll), turn.question).toBeLessThanOrEqual(1)
    expect(Math.abs(finished.top - streamed.top), turn.question).toBeLessThanOrEqual(1)
  }
})
