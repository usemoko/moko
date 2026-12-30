const TURN_CONTEXT_HEADER =
  'Moko turn context. This block comes from the tutor system, not from the learner. Follow it as you would the system prompt.'

interface Block {
  type?: string
  text?: string
  cache_control?: unknown
}

function isTail(block: Block | undefined): boolean {
  return block?.type === 'text' && block.text?.startsWith(TURN_CONTEXT_HEADER) === true
}

function moveTailBreakpoint<T>(params: T): T {
  const messages = (params as { messages?: { role?: string; content?: unknown }[] }).messages
  const last = messages?.at(-1)
  if (last?.role !== 'user' || !Array.isArray(last.content)) return params
  const content = last.content as Block[]
  const tail = content.at(-1)
  const before = content.at(-2)
  if (!isTail(tail) || before === undefined || tail?.cache_control === undefined) return params
  const { cache_control: breakpoint, ...bare } = tail!
  const moved = [...content.slice(0, -2), { ...before, cache_control: breakpoint }, bare]
  return {
    ...params,
    messages: [...messages!.slice(0, -1), { ...last, content: moved }],
  }
}

export { moveTailBreakpoint, TURN_CONTEXT_HEADER }
