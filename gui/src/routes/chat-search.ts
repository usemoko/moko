import type { ChatStart } from '../lib/navigation'

export function validateChatSearch(search: Record<string, unknown>): ChatStart {
  const result: ChatStart = {}
  if (search.start === 'practice' || search.start === 'feedback' || search.start === 'plan') {
    result.start = search.start
  }
  if (typeof search.problemId === 'string') {
    result.problemId = search.problemId
  }
  if (typeof search.message === 'string') {
    result.message = search.message
  }
  return result
}
