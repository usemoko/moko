import { randomUUID } from 'node:crypto'

import { selectExplicitGroundingExcerpts } from '@moko/learning/grounding'
import { describe, expect, it } from 'vite-plus/test'

import {
  createProjectChat,
  findAccount,
  harness,
  KIMI,
  postConfirm,
  seedPdfSource,
} from './grounded-turns-harness'
import { mockKimiChatJson, postChatBody } from './grounded-turns-mocks'
import { expectDelta, expectDoneText, expectEvent } from './sse'

describe('explicit Project sources', () => {
  it('uses bounded, per-source fallback without withheld passages', () => {
    const passages = [
      { id: '1', sourceId: 'a', sourceName: 'A', text: 'secret' },
      { id: '2', sourceId: 'a', sourceName: 'A', text: 'a'.repeat(8000) },
      { id: '3', sourceId: 'b', sourceName: 'B', text: 'banana' },
    ]
    const result = selectExplicitGroundingExcerpts(
      passages,
      'summarize this',
      ['a', 'b'],
      new Set(['1']),
    )
    expect(result?.map((p) => p.id)).toEqual(['2', '3'])
    expect(result?.reduce((n, p) => n + p.text.length, 0)).toBeLessThanOrEqual(6000)
    expect(
      selectExplicitGroundingExcerpts(passages, 'secret', ['a'], new Set(['1', '2'])),
    ).toBeUndefined()
  })

  it('gates, scopes, cites and rejects unavailable references without sending a turn', async () => {
    const ctx = await harness('kimi')
    const calls = mockKimiChatJson('Summary')
    const { projectId, chatId } = await createProjectChat(ctx.app)
    const a = seedPdfSource(ctx.learning, projectId, {
      name: 'A',
      passages: [{ text: 'APPLE_MARKER' }],
    }).sourceId
    const b = seedPdfSource(ctx.learning, projectId, {
      name: 'B',
      passages: [{ text: 'BANANA_MARKER' }],
    }).sourceId
    seedPdfSource(ctx.learning, projectId, {
      name: 'Unselected',
      passages: [{ text: 'UNSELECTED_MARKER' }],
    })
    const other = await createProjectChat(ctx.app)
    const foreign = seedPdfSource(ctx.learning, other.projectId, {
      name: 'Other',
      passages: [{ text: 'FOREIGN_MARKER' }],
    }).sourceId
    const body = { chatId, text: 'summarize this', sourceIds: [a, b] }
    const blocked = await postChatBody(ctx.app, body)
    await expectEvent(blocked.events, 'confirmation-required')
    expect(calls.chats).toHaveLength(0)
    const general = await postChatBody(ctx.app, { ...body, grounding: 'general-help' })
    expect(general.response.status).toBe(400)
    const account = findAccount(await ctx.session.listAccounts(), { provider: KIMI })!
    expect(await postConfirm(ctx.groundingApp, projectId, account.key)).toBe(204)
    for (const id of [foreign, randomUUID()]) {
      const invalid = await postChatBody(ctx.app, { ...body, sourceIds: [a, id] })
      expect(invalid.response.status).toBe(400)
    }
    expect(calls.chats).toHaveLength(0)
    const doneStream = await postChatBody(ctx.app, body)
    await expectDelta(doneStream.events, 'Summary')
    const done = await expectDoneText(doneStream.events, 'Summary')
    expect(done.grounding).toMatchObject({
      kind: 'grounded',
      sources: [{ sourceId: a }, { sourceId: b }],
    })
    const outbound = JSON.stringify(calls.chats[0])
    expect(outbound).toContain('APPLE_MARKER')
    expect(outbound).toContain('BANANA_MARKER')
    expect(outbound).not.toContain('UNSELECTED_MARKER')
    expect(outbound).not.toContain('FOREIGN_MARKER')
  })

  it('does not bypass account eligibility for a fallback excerpt', async () => {
    const ctx = await harness('anthropic')
    const { projectId, chatId } = await createProjectChat(ctx.app)
    const sourceId = seedPdfSource(ctx.learning, projectId, {
      name: 'A',
      passages: [{ text: 'PRIVATE_MARKER' }],
    }).sourceId
    const stream = await postChatBody(ctx.app, {
      chatId,
      text: 'summarize this',
      sourceIds: [sourceId],
    })
    await expectEvent(stream.events, 'grounding-unavailable')
  })
})
