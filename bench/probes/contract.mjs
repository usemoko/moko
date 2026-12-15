import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { median, REPO, run, sidecarEnv, tempDir } from '../lib.mjs'

const TARGETS = [
  {
    id: 'contract.import',
    path: join(REPO, 'packages', 'agent-contract', 'dist', 'index.js'),
    build: 'pnpm --filter @moko/agent-contract build',
  },
  {
    id: 'agent.server.import',
    path: join(REPO, 'packages', 'agent', 'dist', 'server.js'),
    build: 'pnpm build:agent',
  },
]

const TIMER = [
  'const started = performance.now()',
  'await import(process.argv[1])',
  'process.stdout.write(String(performance.now() - started))',
].join('\n')

async function importOnce(path, env) {
  const output = await run(
    process.execPath,
    ['--input-type=module', '-e', TIMER, pathToFileURL(path).href],
    {
      env,
    },
  )
  return Number(output.trim().split('\n').at(-1))
}

async function contract({ runs }) {
  const env = sidecarEnv(tempDir('contract'))
  const metrics = []
  const notes = [`${runs} cold imports each, one fresh node process per import`]
  for (const target of TARGETS) {
    if (!existsSync(target.path)) {
      notes.push(`${target.id} skipped: ${target.path} missing; run \`${target.build}\``)
      continue
    }
    const samples = []
    for (let index = 0; index < runs; index++) {
      samples.push(await importOnce(target.path, env))
    }
    metrics.push({ id: `${target.id}.median`, value: median(samples), unit: 'ms', kind: 'time' })
  }
  return { metrics, notes }
}

export { contract }
