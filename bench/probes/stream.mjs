import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { REPO, run, tempDir } from '../lib.mjs'

const CONFIG = join(REPO, 'bench', 'stream', 'vitest.config.ts')

const PHASE_METRICS = [
  ['commits', 'commits'],
  ['markdownHistory', 'markdown.history'],
  ['markdownStream', 'markdown.live'],
  ['codeBlockMounts', 'codeblock.mounts'],
  ['requests', 'requests'],
]

const PHASES = [
  ['mount', 'open', 'count'],
  ['send', 'send', 'info'],
  ['stream', 'deltas', 'count'],
  ['finish', 'done', 'count'],
]

async function stream({ deltas, messages }) {
  const out = join(tempDir('stream'), 'result.json')
  await run('pnpm', ['exec', 'vp', 'test', 'run', '--config', CONFIG], {
    cwd: REPO,
    env: {
      ...process.env,
      BENCH_STREAM_OUT: out,
      BENCH_STREAM_DELTAS: String(deltas),
      BENCH_STREAM_MESSAGES: String(messages),
    },
  })
  const result = JSON.parse(readFileSync(out, 'utf8'))
  const metrics = []
  for (const [phase, label, kind] of PHASES) {
    for (const [field, name] of PHASE_METRICS) {
      metrics.push({ id: `stream.${label}.${name}`, value: result[phase][field], kind })
    }
  }
  metrics.push(
    { id: 'stream.deltas.render', value: result.stream.renderMs, unit: 'ms', kind: 'time' },
    { id: 'stream.deltas.wall', value: result.stream.wallMs, unit: 'ms', kind: 'time' },
  )
  const notes = [
    `${result.historyMessages} history messages, ${result.deltas} deltas (jsdom; counts are exact, ms are jsdom time)`,
  ]
  for (const [phase, label] of PHASES) {
    const routes = Object.entries(result[phase].routes ?? {})
    if (routes.length > 0) {
      notes.push(
        `${label} requests: ${routes.map(([route, count]) => `${route} ×${count}`).join(', ')}`,
      )
    }
  }
  if (result.unhandled.length > 0) {
    notes.push(`fake sidecar had no route for: ${result.unhandled.join(', ')}`)
  }
  return { metrics, notes, params: { deltas: result.deltas, messages: result.historyMessages } }
}

export { stream }
