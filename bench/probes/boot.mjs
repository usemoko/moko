import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { median, percentile, REPO, sidecarEnv, tempDir } from '../lib.mjs'

const BUNDLE = join(REPO, 'crates', 'shell', 'agent-bundle')
const DEV_SCRIPT = join(REPO, 'packages', 'agent', 'dist', 'local.js')
const HANDSHAKE = /^\d+ \S+\n/u
const TIMEOUT_MS = 30_000

function sidecarCommand(agent) {
  const bundled = { node: join(BUNDLE, 'node'), script: join(BUNDLE, 'dist', 'local.js') }
  const useBundle = agent === 'bundle' || (agent === 'auto' && existsSync(bundled.script))
  if (useBundle) {
    if (!existsSync(bundled.node) || !existsSync(bundled.script)) {
      throw new Error('crates/shell/agent-bundle is incomplete; run `pnpm stage:agent`')
    }
    return { ...bundled, label: 'staged agent-bundle (bundled node)' }
  }
  if (!existsSync(DEV_SCRIPT)) {
    throw new Error('packages/agent/dist/local.js is missing; run `pnpm build:agent` first')
  }
  return { node: process.execPath, script: DEV_SCRIPT, label: 'packages/agent/dist (system node)' }
}

function residentKb(pid) {
  if (process.platform !== 'linux') {
    return
  }
  const status = readFileSync(`/proc/${pid}/status`, 'utf8')
  const kb = /^VmRSS:\s+(?<kb>\d+)/mu.exec(status)?.groups?.kb
  return kb === undefined ? kb : Number(kb)
}

function launchOnce(command, dataDir) {
  return new Promise((resolve, reject) => {
    const started = performance.now()
    const child = spawn(command.node, [command.script, '--managed'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: sidecarEnv(dataDir),
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      fail(new Error(`no handshake within ${TIMEOUT_MS} ms\n${stderr.slice(-2000)}`))
    }, TIMEOUT_MS)
    function fail(error) {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(error)
      }
    }
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.stdout.on('data', (chunk) => {
      stdout += chunk
      if (settled || !HANDSHAKE.test(stdout)) {
        return
      }
      const ms = performance.now() - started
      const rssKb = residentKb(child.pid)
      settled = true
      clearTimeout(timer)
      child.once('exit', () => resolve({ ms, rssKb }))
      child.stdin.end()
    })
    child.on('error', fail)
    child.on('exit', (code) => fail(new Error(`sidecar exited ${code}\n${stderr.slice(-2000)}`)))
  })
}

async function boot({ runs, agent }) {
  const command = sidecarCommand(agent)
  const dataDir = tempDir('sidecar')
  const first = await launchOnce(command, dataDir)
  const samples = []
  for (let index = 0; index < runs; index++) {
    samples.push(await launchOnce(command, dataDir))
  }
  const times = samples.map((sample) => sample.ms)
  const rss = samples.map((sample) => sample.rssKb).filter((kb) => kb !== undefined)
  const metrics = [
    { id: 'boot.handshake.median', value: median(times), unit: 'ms', kind: 'time' },
    { id: 'boot.handshake.p90', value: percentile(times, 0.9), unit: 'ms', kind: 'time' },
    { id: 'boot.handshake.fresh-data', value: first.ms, unit: 'ms', kind: 'time' },
  ]
  if (rss.length > 0) {
    metrics.push({ id: 'boot.rss.median', value: median(rss) * 1024, unit: 'B', kind: 'time' })
  }
  const notes = [
    `${command.label}; ${runs} runs after one fresh-data run; data dir ${dataDir} (temp, deleted on exit)`,
  ]
  if (rss.length === 0) {
    notes.push('RSS skipped: /proc is Linux-only')
  }
  return { metrics, notes }
}

export { boot }
