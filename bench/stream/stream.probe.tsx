import { writeFileSync } from 'node:fs'

import { cleanup } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { Options } from 'react-markdown'
import { afterAll, expect, it, vi } from 'vite-plus/test'

import { deliverDelta, finishReply, mountChat, sendMessage } from './driver'
import { buildHistory, buildStreamReply, splitDeltas } from './fixture'
import { takeCounters } from './seams'

vi.mock('../../gui/src/lib/chat', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  const { streamTap } = await import('./seams')
  return { ...original, streamChat: streamTap.open }
})

vi.mock('react-markdown', async (importOriginal) => {
  const original = await importOriginal<{ default: (options: Options) => ReactNode }>()
  const { recordMarkdownRun } = await import('./seams')
  const Counted = (props: Options) => {
    recordMarkdownRun(props.children)
    return original.default(props)
  }
  return { ...original, default: Counted }
})

const HISTORY_MESSAGES = Number(process.env.BENCH_STREAM_MESSAGES ?? 50)
const DELTAS = Number(process.env.BENCH_STREAM_DELTAS ?? 400)

afterAll(() => {
  cleanup()
})

it('counts renders while a reply streams into a long chat', async () => {
  const history = buildHistory(HISTORY_MESSAGES)
  const reply = buildStreamReply()
  const deltas = splitDeltas(reply, DELTAS)

  const started = performance.now()
  const { unhandled } = await mountChat(history)
  const mount = takeCounters()
  const mountMs = performance.now() - started

  await sendMessage('Why does the inner loop skip the sorted prefix?')
  const send = takeCounters()

  const streamStarted = performance.now()
  for (const delta of deltas) {
    await deliverDelta(delta)
  }
  const stream = takeCounters()
  const streamMs = performance.now() - streamStarted

  await finishReply(reply)
  const finish = takeCounters()

  expect(stream.markdownStream).toBeGreaterThan(0)
  const out = process.env.BENCH_STREAM_OUT
  const result = {
    historyMessages: history.length,
    deltas: deltas.length,
    unhandled: [...new Set(unhandled)],
    mount: { ...mount, wallMs: mountMs },
    send,
    stream: { ...stream, wallMs: streamMs },
    finish,
  }
  if (out === undefined) {
    console.log(JSON.stringify(result, undefined, 2))
  } else {
    writeFileSync(out, JSON.stringify(result))
  }
}, 300_000)
