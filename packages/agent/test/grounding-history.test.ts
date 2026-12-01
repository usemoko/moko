/**
 * Outbound provider history must not replay source-grounded assistant text
 * when the current account is unconfirmed/ineligible, general-help is chosen,
 * or solution passages are withheld (#84 / #98).
 */

import type { ChatDetail } from '@moko/agent-contract'
import { describe, expect, it } from 'vite-plus/test'

import { createProjectChat, harness, KIMI, seedPdfSource } from './grounded-turns-harness'
import { mockKimiChatJson, postChatBody } from './grounded-turns-mocks'
import { expectDelta, expectDoneText, expectSseOk } from './sse'

const SECRET = 'SECRET_GROUNDED_EXCERPT_quorum_majority_never_replay'

describe('grounded history privacy (#98)', () => {
  it('omits prior grounded assistant text from provider history when unconfirmed; GET detail keeps it', async () => {
    const ctx = await harness('kimi')
    const calls = mockKimiChatJson('plain weather reply')
    const { projectId, chatId } = await createProjectChat(ctx.app)
    seedPdfSource(ctx.learning, projectId, {
      name: 'Guide',
      passages: [{ text: 'Quorum requires a majority of voting nodes.', page: 1 }],
    })

    const seeded = ctx.learning.commitTurn(chatId, 'How does quorum work?', {
      text: `Earlier grounded answer citing ${SECRET}`,
      provider: KIMI,
      account: 'key:kimi-console',
      model: 'kimi-for-coding',
      grounding: {
        kind: 'grounded',
        sources: [{ sourceId: 'src', name: 'Guide', page: 1 }],
      },
    })
    expect(seeded).toBe(true)

    // No lexical match → no gate; provider runs without current excerpts.
    const stream = await postChatBody(ctx.app, {
      chatId,
      text: 'How is the weather in Lisbon today?',
    })
    expectSseOk(stream.response)
    await expectDelta(stream.events, 'plain weather reply')
    await expectDoneText(stream.events, 'plain weather reply')

    expect(calls.chats.length).toBeGreaterThanOrEqual(1)
    expect(JSON.stringify(calls.chats)).not.toContain(SECRET)

    const detailRes = await ctx.app.request(`http://127.0.0.1/chats/${chatId}`)
    expect(detailRes.status).toBe(200)
    const detail = (await detailRes.json()) as ChatDetail
    const assistant = detail.messages.find(
      (message) => message.role === 'assistant' && message.text.includes(SECRET),
    )
    expect(assistant).toBeDefined()
    expect(assistant?.role === 'assistant' && assistant.grounding?.kind).toBe('grounded')
  })
})
