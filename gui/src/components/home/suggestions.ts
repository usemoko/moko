export interface Suggestion {
  kind: 'goal' | 'question'
  prompt: string
}

export const SUGGESTIONS: Suggestion[] = [
  { kind: 'goal', prompt: 'I want to learn Rust from scratch' },
  { kind: 'goal', prompt: 'Help me prepare for coding interviews' },
  { kind: 'question', prompt: 'Explain closures in JavaScript' },
  { kind: 'question', prompt: 'Quiz me on Big-O notation' },
]
