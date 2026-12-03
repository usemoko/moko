import { getSupportedThinkingLevels } from '@earendil-works/pi-ai'
import { expect, it } from 'vite-plus/test'

import { assistantReply, mockAnthropicApi, sseResponse } from './chat/helpers'
import { createProjectChat, harness } from './grounded-turns-harness'
import { postChatBody } from './grounded-turns-mocks'
import { expectDelta, expectDoneText } from './sse'

it('advertises model levels, forwards a supported level, and rejects an unsupported one', async () => {
  const ctx = await harness('anthropic')
  const modelsResponse = await ctx.app.request('http://127.0.0.1/auth/models')
  const catalog = (await modelsResponse.json()) as {
    providers: { provider: string; models: { id: string; reasoningLevels?: string[] }[] }[]
  }
  const models = catalog.providers.find((provider) => provider.provider === 'anthropic')!.models
  const option = models.find(
    (model) => model.reasoningLevels?.includes('high') && !model.reasoningLevels.includes('max'),
  )!
  expect(option).toBeDefined()
  const model = ctx.session.models.getModel('anthropic', option.id)!
  expect(option.reasoningLevels).toEqual(getSupportedThinkingLevels(model))
  const account = (await ctx.session.listAccounts()).find(
    (entry) => entry.provider === 'anthropic',
  )!
  const selected = await ctx.app.request('http://127.0.0.1/auth/selection', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'anthropic', account: account.key, model: option.id }),
  })
  expect(selected.status).toBe(204)
  const calls = mockAnthropicApi({ messages: () => sseResponse(assistantReply('Hello')) })
  const { chatId } = await createProjectChat(ctx.app)
  const rejected = await postChatBody(ctx.app, { chatId, text: 'Hi', reasoning: 'max' })
  expect(rejected.response.status).toBe(400)
  expect(calls.messages).toHaveLength(0)
  const stream = await postChatBody(ctx.app, { chatId, text: 'Hi', reasoning: 'high' })
  await expectDelta(stream.events, 'Hello')
  await expectDoneText(stream.events, 'Hello')
  expect(calls.messages).toHaveLength(1)
  expect(calls.messages[0]!.body.thinking).toMatchObject({ type: 'enabled', budget_tokens: 16384 })
  const defaultTurn = await postChatBody(ctx.app, { chatId, text: 'Hi again' })
  await expectDelta(defaultTurn.events, 'Hello')
  await expectDoneText(defaultTurn.events, 'Hello')
  expect(calls.messages[1]!.body.thinking).toEqual({ type: 'disabled' })
})
