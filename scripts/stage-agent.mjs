import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const shell = join(root, 'crates/shell')
const bundle = join(shell, 'agent-bundle')
const version = '26.13.0'
const args = process.argv.slice(2)
const build = args[0] === '--build'
if (build) args.shift()
if (!build && args.length) throw new Error('Usage: stage-agent.mjs [--build [tauri build options]]')

function run(command, commandArgs, cwd = root) {
  const pnpmPath = command === 'pnpm' ? process.env.npm_execpath : undefined
  const javascriptPnpm = pnpmPath && /\.(?:cjs|mjs|js)$/iu.test(pnpmPath)
  const executable = javascriptPnpm ? process.execPath : pnpmPath || command
  const effectiveArgs = javascriptPnpm ? [pnpmPath, ...commandArgs] : commandArgs
  const needsShell =
    process.platform === 'win32' && (executable === 'pnpm' || /\.cmd$/iu.test(executable))
  const quote = (value) => `"${value.replaceAll('"', '""')}"`
  const result = spawnSync(
    needsShell ? quote(executable) : executable,
    needsShell ? effectiveArgs.map(quote) : effectiveArgs,
    {
      cwd,
      stdio: 'inherit',
      shell: needsShell,
    },
  )
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} failed (${result.status ?? result.signal})`)
}

const host = execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim()
const targetIndex = args.findIndex((arg) => arg === '--target' || arg.startsWith('--target='))
if (args.filter((arg) => arg === '--target' || arg.startsWith('--target=')).length > 1) {
  throw new Error('Pass --target only once')
}
const target =
  targetIndex < 0
    ? process.env.CARGO_BUILD_TARGET || host
    : args[targetIndex] === '--target'
      ? args[targetIndex + 1]
      : args[targetIndex].slice('--target='.length)
if (!target || target.startsWith('-')) throw new Error('Missing value for --target')
if (
  target !== host ||
  (process.env.CARGO_BUILD_TARGET && process.env.CARGO_BUILD_TARGET !== host)
) {
  throw new Error(
    `Cross-target staging is unsupported (host: ${host}, target: ${target}); build on the target platform`,
  )
}
const platforms = {
  'aarch64-apple-darwin': 'darwin-arm64',
  'x86_64-apple-darwin': 'darwin-x64',
  'aarch64-unknown-linux-gnu': 'linux-arm64',
  'x86_64-unknown-linux-gnu': 'linux-x64',
  'aarch64-pc-windows-msvc': 'win-arm64',
  'x86_64-pc-windows-msvc': 'win-x64',
}
const platform = platforms[host]
if (!platform) throw new Error(`No native Node distribution configured for ${host}`)
const expectedArch = host.startsWith('aarch64-') ? 'arm64' : 'x64'
if (process.arch !== expectedArch) {
  throw new Error(`Node architecture ${process.arch} does not match Rust host ${host}`)
}
const expectedPlatform = host.includes('-apple-')
  ? 'darwin'
  : host.includes('-windows-')
    ? 'win32'
    : 'linux'
if (process.platform !== expectedPlatform) {
  throw new Error(`Node platform ${process.platform} does not match Rust host ${host}`)
}

async function download(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Download failed: ${url} (${response.status})`)
  return Buffer.from(await response.arrayBuffer())
}

const agentRoot = join(root, 'packages/agent')

function findPackage(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate)
    if (dirname(dir) === dir) throw new Error(`Cannot resolve ${name} from ${from}`)
  }
}

function readPackage(dir) {
  return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
}

const prunedNames = /^(?:\.github|__tests__|docs?|examples?|tests?|CHANGELOG.*|.*\.(?:map|br|d\.[cm]?ts|markdown))$/iu
const keptFiles = {
  mupdf: /^(?:package\.json|LICENSE|dist|dist\/mupdf(?:-wasm)?\.(?:js|wasm))$/u,
  'tesseract.js': /^(?:package\.json|LICENSE\.md|src(?:\/.*)?)$/u,
  'tesseract.js-core': /^(?:package\.json|LICENSE|tesseract-core(?:-relaxedsimd)?(?:-lstm)?\.(?:js|wasm))$/u,
  zlibjs: /^(?:package\.json|LICENSE|bin|bin\/node-zlib\.js)$/u,
  '@tesseract.js-data/eng': /^(?:package\.json|index\.js|4\.0\.0(?:\/.*)?)$/u,
}

function copyPackage(source, destination, name) {
  const kept = keptFiles[name]
  cpSync(source, destination, {
    recursive: true,
    dereference: true,
    filter: (path) => {
      const relativePath = relative(source, path).split(sep).join('/')
      if (relativePath === '') return true
      if (relativePath.split('/')[0] === 'node_modules') return false
      if (/^(?:README|readme)/u.test(basename(path)) || prunedNames.test(basename(path))) {
        return false
      }
      return kept === undefined || kept.test(relativePath)
    },
  })
}

function stageRuntimePackages(names, nodeModules) {
  const placed = new Map()
  const queue = names.map((name) => ({ name, from: agentRoot, parent: undefined }))
  while (queue.length > 0) {
    const { name, from, parent } = queue.shift()
    const source = findPackage(name, from)
    const manifest = readPackage(source)
    const top = join(nodeModules, name)
    const existing = placed.get(top)
    let destination = top
    if (existing === source) continue
    if (existing !== undefined) {
      destination = join(parent, 'node_modules', name)
      if (placed.get(destination) === source) continue
    }
    placed.set(destination, source)
    copyPackage(source, destination, name)
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      queue.push({ name: dependency, from: source, parent: destination })
    }
  }
}

function writeThirdPartyLicenses(moduleIds, destination) {
  const packages = new Map()
  for (const id of moduleIds) {
    if (!isAbsolute(id)) continue
    for (let dir = dirname(id); dirname(dir) !== dir; dir = dirname(dir)) {
      if (dir === agentRoot) break
      const manifestPath = join(dir, 'package.json')
      if (!existsSync(manifestPath)) continue
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      if (manifest.name === undefined) continue
      packages.set(`${manifest.name}@${manifest.version ?? '0.0.0'}`, { dir, manifest })
      break
    }
  }
  const sections = [...packages.entries()]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([id, { dir, manifest }]) => {
      const notices = readdirSync(dir)
        .filter((file) => /^(?:LICEN[CS]E|COPYING|NOTICE)/iu.test(file))
        .map((file) => readFileSync(join(dir, file), 'utf8').trim())
      const license = typeof manifest.license === 'string' ? manifest.license : 'see notice'
      return [`${id} (${license})`, ...notices].join('\n\n')
    })
  writeFileSync(destination, `${sections.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`)
}

const temporary = mkdtempSync(join(tmpdir(), 'moko-agent-'))
try {
  run('pnpm', ['--filter', '@moko/agent', 'build'])
  const deployed = join(temporary, 'agent')
  const { build: rolldownBuild } = await import('rolldown')
  const sidecarConfig = await import(pathToFileURL(join(agentRoot, 'rolldown.config.ts')).href)
  const { output } = await rolldownBuild({
    ...sidecarConfig.default,
    output: { ...sidecarConfig.default.output, dir: join(deployed, 'dist') },
  })
  if (!existsSync(join(deployed, 'dist/local.js')))
    throw new Error('Agent bundle did not produce dist/local.js')
  writeThirdPartyLicenses(
    output.flatMap((file) => (file.type === 'chunk' ? file.moduleIds : [])),
    join(deployed, 'THIRD-PARTY-LICENSES'),
  )
  stageRuntimePackages(sidecarConfig.SIDECAR_RUNTIME_PACKAGES, join(deployed, 'node_modules'))
  writeFileSync(
    join(deployed, 'package.json'),
    `${JSON.stringify({ name: '@moko/agent', private: true, type: 'module' }, null, 2)}\n`,
  )

  const archiveRoot = `node-v${version}-${platform}`
  const archiveName = `${archiveRoot}.${process.platform === 'win32' ? 'zip' : 'tar.gz'}`
  const baseUrl = `https://nodejs.org/dist/v${version}`
  const [checksums, archive] = await Promise.all([
    download(`${baseUrl}/SHASUMS256.txt`),
    download(`${baseUrl}/${archiveName}`),
  ])
  const entry = checksums
    .toString('utf8')
    .split(/\r?\n/u)
    .find((line) => line.endsWith(`  ${archiveName}`))
  const digest = createHash('sha256').update(archive).digest('hex')
  if (!entry || entry.slice(0, 64) !== digest)
    throw new Error(`Node release checksum mismatch for ${archiveName}`)
  const binaryName = process.platform === 'win32' ? 'node.exe' : 'node'
  const archivePath = join(temporary, archiveName)
  const binaryPath = process.platform === 'win32' ? 'node.exe' : 'bin/node'
  writeFileSync(archivePath, archive)
  const tar =
    process.platform === 'win32'
      ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
      : 'tar'
  run(tar, [
    process.platform === 'win32' ? '-xf' : '-xzf',
    archivePath,
    '-C',
    temporary,
    `${archiveRoot}/${binaryPath}`,
    `${archiveRoot}/LICENSE`,
  ])
  copyFileSync(join(temporary, archiveRoot, binaryPath), join(deployed, binaryName))
  copyFileSync(join(temporary, archiveRoot, 'LICENSE'), join(deployed, 'NODE-LICENSE'))
  if (process.platform !== 'win32') chmodSync(join(deployed, binaryName), 0o755)
  if (process.platform === 'linux') run('strip', [join(deployed, binaryName)])

  mkdirSync(bundle, { recursive: true })
  for (const name of readdirSync(bundle)) {
    if (name !== '.gitkeep') rmSync(join(bundle, name), { recursive: true, force: true })
  }
  for (const name of [
    'package.json',
    'dist',
    'node_modules',
    binaryName,
    'NODE-LICENSE',
    'THIRD-PARTY-LICENSES',
  ]) {
    cpSync(join(deployed, name), join(bundle, name), { recursive: true, dereference: true })
  }
  if (build) {
    if (targetIndex < 0) args.push('--target', host)
    run(
      process.execPath,
      ['../../gui/node_modules/@tauri-apps/cli/tauri.js', 'build', ...args],
      shell,
    )
  }
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
