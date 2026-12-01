import { expect } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import type { MessagesRequest } from '../chat/helpers'
import { DRAFT, HINT, SOLUTION, STATEMENT } from './fixtures'
import { readPractice } from './http'

interface OutboundExpectation {
  authorization: string
  model: string
}

function bodyHas(body: Record<string, unknown>, needle: string): boolean {
  return JSON.stringify(body).includes(needle)
}

function expectExcerpt(body: Record<string, unknown>, problemId: string): void {
  const raw = JSON.stringify(body)
  expect(raw).toContain(problemId)
  expect(raw).toContain(STATEMENT)
  expect(raw).toContain(DRAFT)
  expect(raw).toContain(HINT)
  expect(raw).not.toContain(SOLUTION)
}

async function expectActiveProblem(
  app: AgentApp,
  chatId: string,
  problemId: string,
): Promise<void> {
  const practice = await readPractice(app, chatId)
  expect(practice.problem).toMatchObject({
    id: problemId,
    statement: STATEMENT,
    draft: DRAFT,
    status: 'active',
    help: [expect.objectContaining({ kind: 'hint', text: HINT })],
  })
  expect(practice.problem).not.toHaveProperty('solution')
  expect(JSON.stringify(practice.problem)).not.toContain(SOLUTION)
}

function expectSelectedAnthropic(
  requests: MessagesRequest[],
  expected: OutboundExpectation,
  problemId: string,
): void {
  expect(requests.length).toBeGreaterThan(0)
  for (const request of requests) {
    expect(request.authorization).toBe(expected.authorization)
    expect(request.body.model).toBe(expected.model)
    expectExcerpt(request.body, problemId)
  }
}

export { bodyHas, expectActiveProblem, expectExcerpt, expectSelectedAnthropic }
export type { OutboundExpectation }
