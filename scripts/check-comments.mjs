import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { parseSync } from 'vite-plus'

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/u
const SKILL_VENDOR = /^(?:\.agents|\.claude)\//u
const BASELINE = 'scripts/comment-baseline.json'
const prune = process.argv.includes('--prune')
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trimEnd()
const baselinePath = join(root, BASELINE)
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
const paths = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  {
    cwd: root,
    encoding: 'utf8',
  },
).split('\0')

const retained = new Map()
let failed = false
let stale = false

function readSource(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') {
      return
    }
    throw error
  }
}

for (const path of new Set(paths)) {
  if (!SOURCE.test(path) || SKILL_VENDOR.test(path)) {
    continue
  }

  const source = readSource(join(root, path))
  if (source === undefined) {
    continue
  }

  const { comments, errors } = parseSync(path, source)
  if (errors.length > 0) {
    console.error(`${path}: cannot check comments: ${errors[0].message}`)
    failed = true
    continue
  }
  const allowed = new Map()
  for (const hash of baseline[path]?.split(' ') ?? []) {
    allowed.set(hash, (allowed.get(hash) ?? 0) + 1)
  }

  const existing = []
  for (const { start, end } of comments) {
    const text = source.slice(start, end)
    if (start === 0 && text.startsWith('#!')) {
      continue
    }

    const hash = createHash('sha256').update(text).digest('base64url')
    const remaining = allowed.get(hash) ?? 0

    if (remaining === 0) {
      const line = source.slice(0, start).split(/\r\n|[\n\r\u2028\u2029]/u).length
      console.error(`${path}:${line}: new comment; use code, an ADR, or an issue instead`)
      failed = true
    } else {
      allowed.set(hash, remaining - 1)
      existing.push(hash)
    }
  }

  if (existing.length > 0) {
    retained.set(path, existing)
  }
}

for (const [path, comments] of Object.entries(baseline)) {
  if (comments.split(' ').length === retained.get(path)?.length) {
    continue
  }
  stale = true
  if (!prune) {
    console.error(`${path}: unused comment allowance; run pnpm lint:comments --prune`)
  }
}

if (failed || (stale && !prune)) {
  process.exitCode = 1
} else if (stale) {
  const sorted = Object.fromEntries(
    [...retained.keys()].toSorted().map((path) => [path, retained.get(path).join(' ')]),
  )
  writeFileSync(baselinePath, `${JSON.stringify(sorted, undefined, 2)}\n`)
  console.log('Pruned unused comment allowances')
} else {
  console.log('No new comments')
}
