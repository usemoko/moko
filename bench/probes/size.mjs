import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

import { buildGui, REPO } from '../lib.mjs'

const AGENT_BUNDLE = join(REPO, 'crates', 'shell', 'agent-bundle')

function sizes(path) {
  const bytes = readFileSync(path)
  return { raw: bytes.length, gzip: gzipSync(bytes).length }
}

function staticClosure(manifest, key, seen = new Set()) {
  if (seen.has(key)) {
    return seen
  }
  seen.add(key)
  for (const next of manifest[key]?.imports ?? []) {
    staticClosure(manifest, next, seen)
  }
  return seen
}

function sum(list, field) {
  return list.reduce((total, item) => total + item[field], 0)
}

function walk(dir, totals) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(path, totals)
    } else if (entry.isFile()) {
      totals.bytes += statSync(path).size
      totals.files++
    }
  }
  return totals
}

function guiMetrics(outDir) {
  const manifest = JSON.parse(readFileSync(join(outDir, '.vite', 'manifest.json'), 'utf8'))
  const entryKey = Object.keys(manifest).find((key) => manifest[key].isEntry)
  if (entryKey === undefined) {
    throw new Error('build manifest has no entry chunk')
  }
  const html = readFileSync(join(outDir, 'index.html'), 'utf8')
  const entryFile = manifest[entryKey].file
  if (!html.includes(entryFile)) {
    throw new Error(`index.html does not reference the manifest entry ${entryFile}`)
  }
  const closure = [...staticClosure(manifest, entryKey)]
  const bootJs = closure.map((key) => sizes(join(outDir, manifest[key].file)))
  const bootCss = [...new Set(closure.flatMap((key) => manifest[key].css ?? []))].map((file) =>
    sizes(join(outDir, file)),
  )
  const assets = join(outDir, 'assets')
  const allJs = readdirSync(assets)
    .filter((name) => name.endsWith('.js'))
    .map((name) => statSync(join(assets, name)).size)
  const entry = sizes(join(outDir, entryFile))
  return [
    { id: 'gui.entry.js', value: entry.raw, unit: 'B', kind: 'size' },
    { id: 'gui.entry.js.gz', value: entry.gzip, unit: 'B', kind: 'size' },
    { id: 'gui.boot.js', value: sum(bootJs, 'raw'), unit: 'B', kind: 'size' },
    { id: 'gui.boot.js.gz', value: sum(bootJs, 'gzip'), unit: 'B', kind: 'size' },
    { id: 'gui.boot.chunks', value: closure.length, unit: '', kind: 'info' },
    { id: 'gui.boot.css', value: sum(bootCss, 'raw'), unit: 'B', kind: 'size' },
    { id: 'gui.boot.css.gz', value: sum(bootCss, 'gzip'), unit: 'B', kind: 'size' },
    { id: 'gui.all.js', value: allJs.reduce((a, b) => a + b, 0), unit: 'B', kind: 'size' },
    { id: 'gui.all.chunks', value: allJs.length, unit: '', kind: 'info' },
  ]
}

async function size() {
  const { outDir, buildMs } = await buildGui()
  const metrics = guiMetrics(outDir)
  const notes = [`vp build took ${Math.round(buildMs)} ms`]
  if (existsSync(AGENT_BUNDLE)) {
    const totals = walk(AGENT_BUNDLE, { bytes: 0, files: 0 })
    metrics.push(
      { id: 'agent-bundle.bytes', value: totals.bytes, unit: 'B', kind: 'size' },
      { id: 'agent-bundle.files', value: totals.files, unit: '', kind: 'size' },
    )
    notes.push('agent-bundle measured as staged; run `pnpm stage:agent` first to refresh it')
  } else {
    notes.push('agent-bundle skipped: crates/shell/agent-bundle does not exist')
  }
  return { metrics, notes }
}

export { size }
