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

const followUp = 'Follow-up question about the last answer'
const reply = 'Here is the follow-up answer. '.repeat(20)
const assistantReply = {
  role: 'assistant',
  text: reply,
  createdAt: 100,
  provider: 'anthropic',
  account: 'a',
  model: 'm0',
}

let sent = false
let releaseReply: () => void = () => undefined

function firstChatMessages() {
  const history = messages('First')
  return sent
    ? [...history, { role: 'user', text: followUp, createdAt: 99 }, assistantReply]
    : history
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

function sse(events: [string, object][]): string {
  return events
    .map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    .join('')
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000)
  sent = false
  const replyGate = new Promise<void>((resolve) => {
    releaseReply = resolve
  })
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, '__TAURI_INTERNALS__', {
      value: {
        invoke: () => Promise.resolve({ url: 'http://127.0.0.1:8788', token: 'test-fixture' }),
      },
    })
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
    const path = new URL(request.url()).pathname
    if (path === '/chat' && request.method() === 'POST') {
      await replyGate
      sent = true
      await route.fulfill({
        status: 200,
        headers: { ...headers, 'content-type': 'text/event-stream' },
        body: sse([
          ['delta', { text: reply }],
          ['done', { text: reply, provider: 'anthropic', account: 'a', model: 'm0' }],
        ]),
      })
      return
    }
    const response = responses.get(path)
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

async function settledTop(page: Page, text: string) {
  let previous = Number.NaN
  await expect
    .poll(async () => {
      const top = await messageTop(page, text)
      const stable = Math.abs(top - previous) <= 1
      previous = top
      return stable
    })
    .toBe(true)
  return previous
}

test('keeps a sent message where it was placed after the reply finishes', async ({ page }) => {
  await page.goto(`/chat/${firstChat}`)
  await expectSettledAtEnd(page, 'First question 11')
  const message = page.getByRole('textbox', { name: 'Message' })
  await message.fill(followUp)
  await message.press('Enter')
  await expect(viewport(page).getByText(followUp)).toBeVisible()
  const placed = await settledTop(page, followUp)
  expect(placed).toBeLessThan(100)

  releaseReply()
  await expect(viewport(page).getByText(reply.trim()).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /Copy message/u }).last()).toBeAttached()
  await page.waitForTimeout(1000)

  expect(Math.abs((await messageTop(page, followUp)) - placed)).toBeLessThanOrEqual(1)
  await expect(viewport(page).getByText(followUp)).toBeInViewport()
})
