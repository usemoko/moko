import type { ScenarioKey, VariantKey } from './prototype-model'

const VARIANTS: { id: VariantKey; name: string; position: string }[] = [
  { id: 'conversation', name: 'Conversation', position: 'Recap and practice in the message flow' },
  { id: 'companion', name: 'Companion', position: 'A persistent rail beside the conversation' },
  { id: 'focus', name: 'Focus', position: 'Practice takes over the workspace' },
]
const SCENARIOS: { id: ScenarioKey; name: string }[] = [
  { id: 'explanation', name: 'Return after explanation' },
  { id: 'assisted', name: 'Return after assisted attempt' },
  { id: 'unfinished', name: 'Unfinished + model switch' },
]

export { SCENARIOS, VARIANTS }
