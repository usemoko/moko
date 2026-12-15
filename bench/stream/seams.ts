import type { ChatHandlers, ChatRequest, ChatStreamHandle } from '../../gui/src/lib/chat'

interface StreamTap {
  handlers: ChatHandlers | undefined
  open: (body: ChatRequest, handlers: ChatHandlers) => ChatStreamHandle
}

const streamTap: StreamTap = {
  handlers: undefined,
  open(_body, handlers) {
    streamTap.handlers = handlers
    return {
      abort: () => {
        streamTap.handlers = undefined
      },
    }
  },
}

interface Counters {
  commits: number
  renderMs: number
  markdownHistory: number
  markdownStream: number
  codeBlockMounts: number
  requests: number
  routes: Record<string, number>
}

function zeroCounters(): Counters {
  return {
    commits: 0,
    renderMs: 0,
    markdownHistory: 0,
    markdownStream: 0,
    codeBlockMounts: 0,
    requests: 0,
    routes: {},
  }
}

const CODE_BLOCK = '[data-slot="code-block"]'

const probe: {
  counters: Counters
  historyTexts: Set<string>
  observer: MutationObserver | undefined
} = {
  counters: zeroCounters(),
  historyTexts: new Set<string>(),
  observer: undefined,
}

function tallyMutations(records: MutationRecord[]): void {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof Element) {
        probe.counters.codeBlockMounts +=
          (node.matches(CODE_BLOCK) ? 1 : 0) + node.querySelectorAll(CODE_BLOCK).length
      }
    }
  }
}

function watchCodeBlockMounts(root: Node): void {
  probe.observer?.disconnect()
  probe.observer = new MutationObserver(tallyMutations)
  probe.observer.observe(root, { childList: true, subtree: true })
}

function takeCounters(): Counters {
  if (probe.observer !== undefined) {
    tallyMutations(probe.observer.takeRecords())
  }
  const taken = probe.counters
  probe.counters = zeroCounters()
  return taken
}

function recordMarkdownRun(source: unknown): void {
  if (typeof source === 'string' && probe.historyTexts.has(source)) {
    probe.counters.markdownHistory++
  } else {
    probe.counters.markdownStream++
  }
}

function recordRequest(route: string): void {
  probe.counters.requests++
  probe.counters.routes[route] = (probe.counters.routes[route] ?? 0) + 1
}

function recordCommit(actualDuration: number): void {
  probe.counters.commits++
  probe.counters.renderMs += actualDuration
}

export {
  probe,
  recordCommit,
  recordMarkdownRun,
  recordRequest,
  streamTap,
  takeCounters,
  watchCodeBlockMounts,
}
export type { Counters }
