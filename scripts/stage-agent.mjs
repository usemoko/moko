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
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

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

const temporary = mkdtempSync(join(tmpdir(), 'moko-agent-'))
try {
  run('pnpm', ['--filter', '@moko/agent', 'build'])
  const deployed = join(temporary, 'agent')
  run('pnpm', [
    '--filter',
    '@moko/agent',
    'deploy',
    '--legacy',
    '--prod',
    '--optional',
    '--node-linker=hoisted',
    deployed,
  ])

  cpSync(join(root, 'packages/agent/dist'), join(deployed, 'dist'), {
    recursive: true,
    force: true,
  })
  for (const name of ['agent-auth', 'agent-contract', 'learning']) {
    const installed = join(deployed, 'node_modules/@moko', name)
    if (!existsSync(installed))
      throw new Error(`Deployed workspace dependency is missing: @moko/${name}`)
    rmSync(installed, { recursive: true, force: true })
    mkdirSync(installed, { recursive: true })
    copyFileSync(join(root, 'packages', name, 'package.json'), join(installed, 'package.json'))
    cpSync(join(root, 'packages', name, 'dist'), join(installed, 'dist'), { recursive: true })
  }
  copyFileSync(
    join(root, 'packages/agent-auth/LICENSE.oh-my-pi'),
    join(deployed, 'node_modules/@moko/agent-auth/LICENSE.oh-my-pi'),
  )
  if (!existsSync(join(deployed, 'dist/local.js')))
    throw new Error('Agent build did not produce dist/local.js')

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
  run('tar', [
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

  mkdirSync(bundle, { recursive: true })
  for (const name of readdirSync(bundle)) {
    if (name !== '.gitkeep') rmSync(join(bundle, name), { recursive: true, force: true })
  }
  for (const name of ['package.json', 'dist', 'node_modules', binaryName, 'NODE-LICENSE']) {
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
