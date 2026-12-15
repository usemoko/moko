import type { ChatDetail, ChatMessage } from '@moko/agent-contract'

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameValue(item, b[index]))
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left).filter((key) => left[key] !== undefined)
  const rightKeys = Object.keys(right).filter((key) => right[key] !== undefined)
  return keys.length === rightKeys.length && keys.every((key) => sameValue(left[key], right[key]))
}

function keep<T>(prev: T, next: T): T {
  return sameValue(prev, next) ? prev : next
}

function mergeMessages(prev: ChatMessage[], next: ChatMessage[]): ChatMessage[] {
  const merged = next.map((message, index) => {
    const before = prev[index]
    return before === undefined ? message : keep(before, message)
  })
  return merged.length === prev.length && merged.every((message, index) => message === prev[index])
    ? prev
    : merged
}

function mergeChatDetail(prev: ChatDetail | undefined, next: ChatDetail): ChatDetail {
  if (prev === undefined || prev.chat.id !== next.chat.id) {
    return next
  }
  const chat = keep(prev.chat, next.chat)
  const messages = mergeMessages(prev.messages, next.messages)
  const learning = keep(prev.learning, next.learning)
  if (chat === prev.chat && messages === prev.messages && learning === prev.learning) {
    return prev
  }
  return { ...next, chat, messages, ...(learning === undefined ? {} : { learning }) }
}

function mergeInto(next: ChatDetail): (prev: ChatDetail | undefined) => ChatDetail {
  return (prev) => mergeChatDetail(prev, next)
}

export { mergeChatDetail, mergeInto }
