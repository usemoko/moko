import { NEVER_FINISHES } from '@moko/agent-contract/prediction-checks'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { predictionMatches } from '@moko/learning/prediction-checks'
import { describe, expect, it } from 'vite-plus/test'

import { createAgentServices, createApp } from '../src/index'
import { createLearningRunState, toolsForMode } from '../src/routes/chat/learning-tools'
import { PREDICTION_CHECK_TOOL } from '../src/routes/chat/prediction-check-tool'
import { detectToolchains } from '../src/runner/code-runner'
import { postJson } from './helpers'

const ATTRIBUTION = { provider: 'anthropic', account: 'a@example.com', model: 'claude-x' }
const SNIPPET = "const xs = [3, 1, 2]\nxs.sort()\nconsole.log(xs.join(','))"
const THROWS = "console.log('start')\nnull.x"

function predictionTool(mode: 'normal' | 'problem' = 'normal') {
  const state = createLearningRunState(mode)
  const tool = toolsForMode(state).find((t) => t.name === PREDICTION_CHECK_TOOL)
  return { state, tool }
}

describe('ask_prediction_check tool', () => {
  it('records a check effect with the snippet and shows the code in the reply', async () => {
    const { state, tool } = predictionTool()
    await tool!.execute('call', {
      question: 'What does this print?',
      language: 'javascript',
      code: SNIPPET,
      tag: 'arrays',
    })
    expect(state.effects).toEqual([
      {
        kind: 'check',
        question: 'What does this print?',
        tag: 'arrays',
        snippet: { language: 'javascript', code: SNIPPET },
      },
    ])
    expect(state.replyText).toContain('```javascript\n' + SNIPPET)
  })

  it('rejects unknown languages and is offered only on normal turns', async () => {
    const { state, tool } = predictionTool()
    const result = await tool!.execute('call', { language: 'ruby', code: 'puts 1' })
    expect(result.isError).toBe(true)
    expect(state.effects).toEqual([])
    expect(predictionTool('problem').tool).toBeUndefined()
  })
})

describe('predictionMatches', () => {
  it('ignores trailing whitespace and line endings only', () => {
    const done = (output: string) => ({ status: 'completed' as const, output })
    expect(predictionMatches('1,2,3\r\n', done('1,2,3\n'))).toBe(true)
    expect(predictionMatches('  a  \nb', done('a\nb'))).toBe(false)
    expect(predictionMatches('3,1,2', done('1,2,3\n'))).toBe(false)
  })

  it('matches a timed-out run only against the never-finishes prediction', () => {
    const hung = { status: 'timed_out' as const, output: 'tick\n' }
    expect(predictionMatches(NEVER_FINISHES, hung)).toBe(true)
    expect(predictionMatches('tick', hung)).toBe(false)
    expect(predictionMatches(NEVER_FINISHES, { status: 'completed', output: 'done' })).toBe(false)
  })
})

describe('prediction check routes', () => {
  async function harness(complete: boolean) {
    const learning = createLearningStore(':memory:')
    const toolchains = (await detectToolchains()).filter((t) => t.language === 'javascript')
    const services = createAgentServices({
      learningStore: learning,
      detectToolchains: async () => toolchains,
    })
    if (complete) {
      await services.execution.detect()
      services.execution.setConsent(true)
    }
    return { app: createApp(services), learning, services }
  }

  function seed(learning: LearningStore, code = SNIPPET) {
    const chatId = learning.createChat().id
    learning.commitTurn(chatId, 'Teach me sort', { ...ATTRIBUTION, text: 'Predict it.' }, [
      {
        kind: 'check',
        question: 'What does this print?',
        snippet: { language: 'javascript', code },
      },
    ])
    const checkId = learning.predictions.latest(chatId)!.id
    return { chatId, checkId }
  }

  it('shows the open check without any output before the learner predicts', async () => {
    const { app, learning } = await harness(true)
    const { chatId } = seed(learning)
    const res = await app.request(`/chats/${chatId}/prediction-check`)
    const body = (await res.json()) as { check: Record<string, unknown>; setupComplete: boolean }
    expect(body.setupComplete).toBe(true)
    expect(body.check).toMatchObject({ outcome: 'pending', language: 'javascript' })
    expect(body.check).not.toHaveProperty('run')
    expect(body.check).not.toHaveProperty('prediction')
    expect(learning.teachingState(chatId).pendingCheck).toBe(true)
  })

  it('records the prediction, runs the snippet and settles a match as answered', async () => {
    const { app, learning } = await harness(true)
    const { chatId, checkId } = seed(learning)
    const res = await postJson(app, `/chats/${chatId}/prediction-checks/${checkId}/prediction`, {
      prediction: '1,2,3',
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      check: { outcome: 'answered', prediction: '1,2,3', run: { status: 'completed' } },
    })
    expect(learning.teachingState(chatId).pendingCheck).toBe(false)
    const again = await postJson(app, `/chats/${chatId}/prediction-checks/${checkId}/prediction`, {
      prediction: '3,2,1',
    })
    expect(again.status).toBe(409)
  })

  it('settles a mismatch as missed and shows the error line for a throwing snippet', async () => {
    const { app, learning } = await harness(true)
    const { chatId, checkId } = seed(learning, THROWS)
    const res = await postJson(app, `/chats/${chatId}/prediction-checks/${checkId}/prediction`, {
      prediction: 'start',
    })
    const body = (await res.json()) as { check: { outcome: string; run: { output: string } } }
    expect(body.check.outcome).toBe('missed')
    expect(body.check.run.output).toMatch(/^start\nTypeError: /u)
  })

  it('settles a snippet that never finishes', async () => {
    const { app, learning } = await harness(true)
    const { chatId, checkId } = seed(learning, 'while (true) {}')
    const res = await postJson(app, `/chats/${chatId}/prediction-checks/${checkId}/prediction`, {
      prediction: NEVER_FINISHES,
    })
    expect(await res.json()).toMatchObject({
      check: { outcome: 'answered', run: { status: 'timed_out' } },
    })
  }, 15_000)

  it('keeps the check open while setup is incomplete and runs once setup is done', async () => {
    const { app, learning, services } = await harness(false)
    const { chatId, checkId } = seed(learning)
    const runPath = `/chats/${chatId}/prediction-checks/${checkId}/runs`
    expect((await postJson(app, runPath, {})).status).toBe(409)
    const gated = await postJson(app, `/chats/${chatId}/prediction-checks/${checkId}/prediction`, {
      prediction: '3,1,2',
    })
    expect(await gated.json()).toMatchObject({
      setupComplete: false,
      check: { outcome: 'pending', prediction: '3,1,2', run: { status: 'unavailable' } },
    })
    expect(learning.teachingState(chatId).pendingCheck).toBe(true)

    await services.execution.detect()
    services.execution.setConsent(true)
    const ran = await postJson(app, runPath, {})
    expect(await ran.json()).toMatchObject({
      setupComplete: true,
      check: { outcome: 'missed', run: { status: 'completed', output: '1,2,3\n' } },
    })
  })

  it('returns 404 for a check in another chat', async () => {
    const { app, learning } = await harness(true)
    const { checkId } = seed(learning)
    const other = learning.createChat().id
    const res = await postJson(app, `/chats/${other}/prediction-checks/${checkId}/prediction`, {
      prediction: 'x',
    })
    expect(res.status).toBe(404)
  })
})
