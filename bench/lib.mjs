import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = join(import.meta.dirname, '..')
const GUI = join(REPO, 'gui')

function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function percentile(values, fraction) {
  const sorted = values.toSorted((a, b) => a - b)
  const rank = Math.ceil(fraction * sorted.length) - 1
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))]
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options })
    let output = ''
    child.stdout.on('data', (chunk) => {
      output += chunk
    })
    child.stderr.on('data', (chunk) => {
      output += chunk
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) {
        resolve(output)
      } else {
        reject(new Error(`${command} ${args.join(' ')} exited ${code}\n${output.slice(-4000)}`))
      }
    })
  })
}

function tempDir(label) {
  const dir = mkdtempSync(join(tmpdir(), `moko-bench-${label}-`))
  process.once('exit', () => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const cache = { guiBuild: undefined }

function buildGui() {
  cache.guiBuild ??= (async () => {
    const outDir = join(tempDir('gui'), 'dist')
    const started = performance.now()
    await run(
      'pnpm',
      [
        'exec',
        'vp',
        'build',
        '--outDir',
        outDir,
        '--emptyOutDir',
        '--manifest',
        '--logLevel',
        'warn',
      ],
      { cwd: GUI },
    )
    if (!existsSync(join(outDir, 'index.html'))) {
      throw new Error(`vp build produced no index.html in ${outDir}`)
    }
    return { outDir, buildMs: performance.now() - started }
  })()
  return cache.guiBuild
}

function sidecarEnv(dataDir) {
  return {
    ...process.env,
    HOME: dataDir,
    USERPROFILE: dataDir,
    XDG_DATA_HOME: dataDir,
    LOCALAPPDATA: dataDir,
    MOKO_LEARNING_STORE_PATH: join(dataDir, 'learning.db'),
    MOKO_CREDENTIAL_STORE_PATH: join(dataDir, 'agent-auth.db'),
  }
}

export { buildGui, GUI, median, percentile, REPO, run, sidecarEnv, tempDir }
