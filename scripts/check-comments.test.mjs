import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('check-comments.mjs', import.meta.url))

function encoded(baseline) {
  return Object.fromEntries(
    Object.entries(baseline).map(([path, comments]) => [
      path,
      comments.map((text) => createHash('sha256').update(text).digest('base64url')).join(' '),
    ]),
  )
}

function repo(t, baseline = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'moko-comment-lint-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  execFileSync('git', ['init', '--quiet'], { cwd })
  mkdirSync(join(cwd, 'scripts'))
  const baselinePath = join(cwd, 'scripts/comment-baseline.json')
  writeFileSync(baselinePath, JSON.stringify(encoded(baseline)))
  return {
    cwd,
    baseline: () => JSON.parse(readFileSync(baselinePath, 'utf8')),
    write: (name, source) => writeFileSync(join(cwd, name), source),
    run: (...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' }),
  }
}

test('reports comments in TSX, not regexes, strings, or JSX text', (t) => {
  const tree = repo(t)
  const code = [
    'const text = `https://example.com /* not a comment */`',
    'const regex = /[//]/',
    'const view = <p>emoji 😀 // visible text</p>',
  ].join('\n')
  tree.write('view.tsx', code)
  assert.equal(tree.run().status, 0)

  tree.write('view.tsx', `${code}\nconst item = <p>😀{/* new */}</p> // also new\n`)
  const result = tree.run()
  assert.equal(result.status, 1)
  assert.equal(result.stderr.match(/view\.tsx:4: new comment/gu)?.length, 2)
})

test('allows line-number changes but rejects duplicate comments', (t) => {
  const tree = repo(t, { 'legacy.ts': ['// existing'] })
  tree.write('legacy.ts', 'const n = 1\n\n// existing\n')
  assert.equal(tree.run().status, 0)

  tree.write('legacy.ts', '// existing\n// existing\n')
  assert.match(tree.run().stderr, /legacy\.ts:2: new comment/u)
})

test('rejects replacements and file moves; prune cannot add allowances', (t) => {
  const tree = repo(t, { 'legacy.ts': ['// existing'] })
  tree.write('legacy.ts', '// edited\n')
  tree.write('moved.ts', '// existing\n')
  const result = tree.run('--prune')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /legacy\.ts:1: new comment/u)
  assert.match(result.stderr, /moved\.ts:1: new comment/u)
  assert.deepEqual(tree.baseline(), encoded({ 'legacy.ts': ['// existing'] }))
})

test('forces allowances to shrink after comments are removed', (t) => {
  const tree = repo(t, { 'legacy.ts': ['// keep', '// remove'] })
  tree.write('legacy.ts', '// keep\n')

  const result = tree.run()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /legacy\.ts: unused comment allowance/u)
  assert.equal(tree.run('--prune').status, 0)
  assert.deepEqual(tree.baseline(), encoded({ 'legacy.ts': ['// keep'] }))
  assert.equal(tree.run().status, 0)
})

test('prunes allowances for a deleted tracked file', (t) => {
  const tree = repo(t, { 'deleted.ts': ['// gone'] })
  tree.write('deleted.ts', '// gone\n')
  execFileSync('git', ['add', 'deleted.ts'], { cwd: tree.cwd })
  rmSync(join(tree.cwd, 'deleted.ts'))

  assert.match(tree.run().stderr, /deleted\.ts: unused comment allowance/u)
  assert.equal(tree.run('--prune').status, 0)
  assert.deepEqual(tree.baseline(), {})
})
