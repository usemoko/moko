import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { PredictionSnippet } from '@moko/learning'

import { snippetRefusal } from '../../runner/snippet-guard.js'
import type { LearningRunState } from './learning-tools.js'

const PREDICTION_CHECK_TOOL = 'ask_prediction_check'
const CODE_LIMIT = 4000
const LANGUAGES = ['python', 'javascript'] as const

function result(text: string, isError = false): AgentToolResult {
  return {
    content: [{ type: 'text', text }],
    details: {},
    terminate: true,
    ...(isError ? { isError: true } : {}),
  }
}

function field(params: unknown, key: string): string | undefined {
  if (params === null || typeof params !== 'object') return undefined
  const value: unknown = Object.entries(params).find(([name]) => name === key)?.[1]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function readSnippet(params: unknown): PredictionSnippet | undefined {
  const language = LANGUAGES.find((name) => name === field(params, 'language'))
  const code = field(params, 'code')
  if (language === undefined || code === undefined || code.length > CODE_LIMIT) return undefined
  return { language, code }
}

function predictionReply(question: string, snippet: PredictionSnippet): string {
  return `${question}\n\n\`\`\`${snippet.language}\n${snippet.code}\n\`\`\``
}

function askPredictionCheckTool(state: LearningRunState): AgentTool {
  return {
    name: PREDICTION_CHECK_TOOL,
    label: 'Ask prediction check',
    description:
      'Ask the learner to predict what a short, self-contained program prints before Moko runs it on their computer. Use when reading code and forming a model of what it does is the point. The program must not read input, touch files or the network, and should finish instantly. Do not state or hint at the output; you will not see it. The snippet is shown to the learner below the question.',
    parameters: {
      type: 'object',
      additionalProperties: true,
      properties: {
        question: { type: 'string' },
        language: { type: 'string', enum: [...LANGUAGES] },
        code: { type: 'string' },
        tag: { type: 'string' },
      },
    },
    execute: async (_id, params) => {
      state.sawToolCall = true
      if (state.mode !== 'normal') return result('That tool is not available on this turn.', true)
      const question = field(params, 'question') ?? 'What does this print?'
      const snippet = readSnippet(params)
      if (snippet === undefined) return result('Invalid tool arguments.', true)
      const refusal = snippetRefusal(snippet)
      if (refusal !== undefined) return result(refusal, true)
      const tag = field(params, 'tag')
      state.effects.push({
        kind: 'check',
        question,
        snippet,
        ...(tag !== undefined ? { tag } : {}),
      })
      state.replyText = predictionReply(question, snippet)
      return result(state.replyText)
    },
  }
}

export { askPredictionCheckTool, PREDICTION_CHECK_TOOL }
