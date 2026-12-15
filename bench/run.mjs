import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { REPO } from './lib.mjs'
import { boot } from './probes/boot.mjs'
import { contract } from './probes/contract.mjs'
import { size } from './probes/size.mjs'
import { store } from './probes/store.mjs'
import { stream } from './probes/stream.mjs'
import { webview } from './probes/webview.mjs'

const PROBES = { size, boot, contract, stream, webview, store }
const BASELINE = join(REPO, 'bench', 'baseline.json')
const SIZE_TOLERANCE = 0.01
const TIME_TOLERANCE = 0.5
const TIME_FLOOR_MS = 5

const USAGE = `usage: pnpm bench [probe...] [options]

probes: ${Object.keys(PROBES).join(', ')} (default: all)

options:
  --update        write the measured values to bench/baseline.json
  --json          print machine-readable JSON instead of the table
  --strict        also gate timings: fail when one is more than 50 % (and, for ms,
                  5 ms) worse than the baseline. Timings are noisy and machine-bound,
                  so this is for before/after runs on one machine, not pre-push
  --runs <n>      samples per timing probe (default 7, webview 5)
  --deltas <n>    streamed deltas in the stream probe (default 100)
  --messages <n>  history messages in the stream probe (default 50)
  --agent <a>     sidecar for boot: auto | bundle | dev (default auto)
  --help          show this message`

function parseCli() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      update: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      strict: { type: 'boolean', default: false },
      runs: { type: 'string' },
      deltas: { type: 'string', default: '100' },
      messages: { type: 'string', default: '50' },
      agent: { type: 'string', default: 'auto' },
      help: { type: 'boolean', default: false },
    },
  })
  const unknown = positionals.filter((name) => !(name in PROBES))
  if (values.help || unknown.length > 0) {
    if (unknown.length > 0) {
      console.error(`unknown probe: ${unknown.join(', ')}`)
    }
    console.error(USAGE)
    process.exit(values.help ? 0 : 2)
  }
  if (!['auto', 'bundle', 'dev'].includes(values.agent)) {
    console.error(`--agent must be auto, bundle or dev`)
    process.exit(2)
  }
  return { values, names: positionals.length > 0 ? positionals : Object.keys(PROBES) }
}

function readBaseline() {
  return existsSync(BASELINE)
    ? JSON.parse(readFileSync(BASELINE, 'utf8'))
    : { probes: {}, metrics: {} }
}
function judgeTime(metric, previous) {
  const slack = metric.unit === 'ms' ? TIME_FLOOR_MS : 0
  const worse = metric.value - previous.value
  if (worse > previous.value * TIME_TOLERANCE && worse > slack) {
    return 'REGRESSED'
  }
  const better = -worse
  return better > metric.value * TIME_TOLERANCE && better > slack ? 'improved' : 'ok'
}

function judge(metric, previous, { paramsMatch, strict }) {
  if (previous === undefined) {
    return 'new'
  }
  if (metric.kind === 'info' || (metric.kind === 'time' && !strict)) {
    return 'info'
  }
  if (!paramsMatch) {
    return 'params differ'
  }
  if (metric.kind === 'time') {
    return judgeTime(metric, previous)
  }
  const limit = metric.kind === 'size' ? previous.value * (1 + SIZE_TOLERANCE) : previous.value
  if (metric.value > limit) {
    return 'REGRESSED'
  }
  return metric.value < previous.value ? 'improved' : 'ok'
}

function formatValue(value, unit) {
  if (value === undefined) {
    return '-'
  }
  if (unit === 'B') {
    if (value >= 1e6) {
      return `${(value / 1e6).toFixed(2)} MB`
    }
    return value >= 1e3 ? `${(value / 1e3).toFixed(1)} kB` : `${value} B`
  }
  if (unit === 'ms') {
    return `${Math.round(value)} ms`
  }
  return String(value)
}

function formatDelta(value, previous) {
  if (previous === undefined || previous === 0) {
    return previous === 0 && value !== 0 ? 'n/a' : '-'
  }
  const delta = ((value - previous) / previous) * 100
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`
}

function printTable(rows) {
  const header = ['metric', 'baseline', 'current', 'delta', 'status']
  const cells = rows.map((row) => [
    row.id,
    formatValue(row.baseline, row.unit),
    formatValue(row.value, row.unit),
    formatDelta(row.value, row.baseline),
    row.status,
  ])
  const widths = header.map((title, column) =>
    Math.max(title.length, ...cells.map((cell) => cell[column].length)),
  )
  const line = (cell) =>
    cell
      .map((text, column) =>
        column === 0 ? text.padEnd(widths[column]) : text.padStart(widths[column]),
      )
      .join('  ')
  console.log(line(header))
  console.log(widths.map((width) => '-'.repeat(width)).join('  '))
  for (const cell of cells) {
    console.log(line(cell))
  }
}

async function main() {
  const { values, names } = parseCli()
  const baseline = readBaseline()
  const options = {
    agent: values.agent,
    deltas: Number(values.deltas),
    messages: Number(values.messages),
  }
  const results = []
  for (const name of names) {
    const runs = Number(values.runs ?? (name === 'webview' ? 5 : 7))
    const started = performance.now()
    const result = await PROBES[name]({ ...options, runs }).catch((error) => ({
      error: error instanceof Error ? error.message : String(error),
    }))
    results.push({ name, seconds: (performance.now() - started) / 1000, ...result })
  }

  const rows = []
  for (const result of results) {
    const paramsMatch =
      JSON.stringify(result.params ?? {}) ===
      JSON.stringify(baseline.probes[result.name]?.params ?? result.params ?? {})
    for (const metric of result.metrics ?? []) {
      const previous = baseline.metrics[metric.id]
      rows.push({
        ...metric,
        probe: result.name,
        baseline: previous?.value,
        status: judge(metric, previous, { paramsMatch, strict: values.strict }),
      })
    }
  }
  const regressions = rows.filter((row) => row.status === 'REGRESSED')
  const failures = results.filter((result) => result.error !== undefined)

  if (values.update) {
    for (const result of results.filter((entry) => entry.metrics !== undefined)) {
      baseline.probes[result.name] = { params: result.params ?? {} }
      for (const metric of result.metrics) {
        baseline.metrics[metric.id] = {
          value: Number.isInteger(metric.value) ? metric.value : Number(metric.value.toFixed(1)),
          ...(metric.unit === undefined || metric.unit === '' ? {} : { unit: metric.unit }),
          kind: metric.kind,
        }
      }
    }
    writeFileSync(BASELINE, `${JSON.stringify(baseline, undefined, 2)}\n`)
  }

  if (values.json) {
    console.log(JSON.stringify({ results, rows, regressions: regressions.map((row) => row.id) }))
  } else {
    printTable(rows)
    console.log('')
    for (const result of results) {
      const status = result.error ?? result.skipped
      const head = `${result.name} (${result.seconds.toFixed(1)} s)`
      if (result.error !== undefined) {
        console.log(`${head}: FAILED: ${status}`)
      } else if (result.skipped === undefined) {
        console.log(`${head}: ${(result.notes ?? []).join('; ')}`)
      } else {
        console.log(`${head}: skipped: ${status}`)
      }
    }
    if (values.update) {
      console.log(`\nbaseline written to ${BASELINE}`)
    }
    if (regressions.length > 0) {
      console.log(
        `\n${regressions.length} gated metric(s) regressed: ${regressions.map((row) => row.id).join(', ')}`,
      )
    }
  }
  if (failures.length > 0 || (regressions.length > 0 && !values.update)) {
    process.exitCode = 1
  }
}

await main()
