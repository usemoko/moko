import type { Api, Credential, Model } from '@earendil-works/pi-ai'

import type { AgentSession } from '../../session.js'
import { modelsForCredential } from '../../session/turn.js'
import type { ProjectPicker } from './filing-tool.js'

const PICK_PROJECT = 'pick_project'

const SYSTEM_PROMPT = [
  "You decide whether a new learning chat belongs in one of the learner's existing Projects.",
  'Pick a Project only when the chat pursues the same learning goal or subject.',
  'Sharing a programming language, a generic word like "coding" or "patterns", or a broad field is not enough.',
  `Call ${PICK_PROJECT} exactly once with the number of the Project, or null when none fits.`,
].join(' ')

function pathLine(path: readonly string[]): string {
  return path.length === 0 ? '' : `\n   Path: ${path.join('; ')}`
}

function createProjectPicker(
  session: AgentSession,
  model: Model<Api>,
  credential: Credential,
): ProjectPicker {
  return async (intent, candidates) => {
    const listing = candidates
      .map(
        (project, index) =>
          `${index + 1}. ${project.title}\n   Goal: ${project.goal}${pathLine(project.path)}`,
      )
      .join('\n')
    const content = [
      `New chat: ${intent.title}`,
      `Goal: ${intent.goal}`,
      '',
      'Existing Projects:',
      listing,
    ].join('\n')
    try {
      const reply = await modelsForCredential(
        session.models,
        model.provider,
        credential,
      ).completeSimple(
        model,
        {
          systemPrompt: SYSTEM_PROMPT,
          messages: [{ role: 'user', content, timestamp: Date.now() }],
          tools: [
            {
              name: PICK_PROJECT,
              description: 'Choose the Project this chat belongs in, or null for none.',
              parameters: {
                type: 'object',
                properties: { project: { type: ['integer', 'null'] } },
                required: ['project'],
              },
            },
          ],
        },
        { transport: 'sse' },
      )
      const call = reply.content.find(
        (block) => block.type === 'toolCall' && block.name === PICK_PROJECT,
      )
      if (call === undefined || call.type !== 'toolCall') return undefined
      const value: unknown = (call.arguments as Record<string, unknown>).project
      if (value === null) return null
      if (typeof value !== 'number' || !Number.isInteger(value)) return undefined
      return value >= 1 && value <= candidates.length ? value - 1 : undefined
    } catch {
      return undefined
    }
  }
}

export { createProjectPicker }
