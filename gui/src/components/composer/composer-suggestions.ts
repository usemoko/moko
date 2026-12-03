import type { ComposerTrigger } from './mention-text'

export interface ComposerCommand {
  name: string
  description: string
  run: () => void
}

interface SuggestionLabel {
  id: string
  name: string
  description: string
}

export type ComposerSuggestion = SuggestionLabel &
  ({ kind: 'source' } | { kind: 'skill'; prompt: string } | { kind: 'command'; run: () => void })

export const suggestionLabels: Record<ComposerTrigger, string> = {
  '@': 'Project sources',
  $: 'Study skills',
  '/': 'Commands',
}

export const studySkills: ComposerSuggestion[] = [
  {
    id: 'explain',
    kind: 'skill',
    name: 'explain',
    description: 'Connect a concrete example to the general rule.',
    prompt: 'Explain this with a concrete example, then connect it to the general rule:',
  },
  {
    id: 'practice',
    kind: 'skill',
    name: 'practice',
    description: 'Try an independent practice problem.',
    prompt: 'Give me a fresh practice problem without revealing the solution.',
  },
  {
    id: 'quiz',
    kind: 'skill',
    name: 'quiz',
    description: 'Check recall one question at a time.',
    prompt: 'Quiz me one question at a time and revisit anything I miss.',
  },
  {
    id: 'review-notes',
    kind: 'skill',
    name: 'review-notes',
    description: 'Find gaps and unclear claims in your notes.',
    prompt: 'Review my notes for gaps, unclear wording, and claims I should double-check:',
  },
  {
    id: 'socratic',
    kind: 'skill',
    name: 'socratic',
    description: 'Work through the idea with guiding questions.',
    prompt: 'Ask me one guiding question at a time and let me work out the next step:',
  },
  {
    id: 'study-plan',
    kind: 'skill',
    name: 'study-plan',
    description: 'Break a learning goal into topics and checkpoints.',
    prompt: 'Turn this learning goal into a study plan with small checkpoints:',
  },
  {
    id: 'summarize',
    kind: 'skill',
    name: 'summarize',
    description: 'Recap the main ideas and takeaways.',
    prompt: 'Summarize the main ideas and give me a few concrete takeaways:',
  },
]
