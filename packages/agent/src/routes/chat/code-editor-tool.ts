import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { ChatCodeEditorOpenPayload, CodeLanguage } from '@moko/agent-contract'
import { CODE_LANGUAGES } from '@moko/agent-contract/code-notes'

import { createRefusals, toolResult } from './tool-refusals.js'

const OPEN_CODE_EDITOR = 'open_code_editor'
const MAX_NAME = 80
const MAX_STARTER_LINES = 3

interface EditorState {
  open: ChatCodeEditorOpenPayload | undefined
}

function argument(params: unknown, key: string): unknown {
  if (params === null || typeof params !== 'object' || !(key in params)) return undefined
  const record: Record<string, unknown> = { ...params }
  return record[key]
}

function languageArgument(params: unknown): CodeLanguage | undefined {
  const value = argument(params, 'language')
  return CODE_LANGUAGES.find((item) => item === value)
}

function fileNameArgument(params: unknown): string | undefined {
  const value = argument(params, 'name')
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed.slice(0, MAX_NAME)
}

const SIGNATURE = /^(async\s+)?(def|function)\b/iu
const COMMENT = /^(#|\/\/|\/\*|\*)/u
const FILLER = /^(pass|\.\.\.|\}|\};?)$/u

function isSignatureOnly(starter: string): boolean {
  const lines = starter.split('\n')
  if (lines.length > MAX_STARTER_LINES) return false
  let signatures = 0
  for (const line of lines.map((item) => item.trim())) {
    if (line === '' || COMMENT.test(line) || FILLER.test(line)) continue
    if (!SIGNATURE.test(line)) return false
    signatures += 1
  }
  return signatures <= 1
}

function openCodeEditorTool(state: EditorState): AgentTool {
  const refusals = createRefusals('Answer the learner without opening the editor.')
  return {
    name: OPEN_CODE_EDITOR,
    label: "Open the learner's code editor",
    description:
      "Open the learner's code editor beside the chat. Give the language (python, javascript or pseudocode), an optional file name, and an optional starter of at most 3 lines: one function signature, a comment line and pass/... only, never any of the solution.",
    parameters: {
      type: 'object',
      additionalProperties: true,
      properties: {
        language: { type: 'string', enum: [...CODE_LANGUAGES] },
        name: { type: 'string' },
        starter: { type: 'string' },
      },
      required: ['language'],
    },
    execute: async (_id, params) => {
      const exhausted = refusals.exhausted()
      if (exhausted !== undefined) return exhausted
      const language = languageArgument(params)
      if (language === undefined) {
        return refusals.refuse(`Give language as ${CODE_LANGUAGES.join(', ')}.`)
      }
      const starterValue = argument(params, 'starter')
      const starter =
        typeof starterValue === 'string' && starterValue.trim() !== ''
          ? starterValue.replace(/\s+$/u, '')
          : undefined
      if (starter !== undefined && !isSignatureOnly(starter)) {
        return refusals.refuse(
          'Starter refused: give at most 3 lines with one function signature, a comment line and pass/..., or leave it out.',
        )
      }
      const file = fileNameArgument(params)
      state.open = {
        language,
        ...(file !== undefined ? { name: file } : {}),
        ...(starter !== undefined ? { starter } : {}),
      }
      return toolResult('The editor will open when your reply ends. Now answer the learner.')
    },
  }
}

const GUIDANCE = [
  '## Code editor',
  `When you invite the learner to write code (e.g. "try writing it in Python"), call ${OPEN_CODE_EDITOR} so the editor opens beside the chat with the language set. Prefill at most the function signature and one comment line as the starter; the solution is theirs to write. Still answer in text and say the editor is open.`,
].join('\n\n')

interface CodeEditorOpening {
  tool: AgentTool
  guidance: string
  apply: () => ChatCodeEditorOpenPayload | undefined
}

function prepareCodeEditorOpening(): CodeEditorOpening {
  const state: EditorState = { open: undefined }
  return { tool: openCodeEditorTool(state), guidance: GUIDANCE, apply: () => state.open }
}

export { OPEN_CODE_EDITOR, prepareCodeEditorOpening }
export type { CodeEditorOpening }
