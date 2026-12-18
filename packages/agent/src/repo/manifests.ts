import type { RepoReader } from './reader.js'

interface ManifestPackage {
  name: string
  version: string
}

const MAX_PACKAGES = 40
const NAME = /^@?[A-Za-z0-9][\w.-]*(\/[\w.-]+)?$/u
const VERSION = /^[\w.*^~<>=!, +-]{1,40}$/u

function clean(name: string, version: string): ManifestPackage | undefined {
  const n = name.trim()
  const v = version.trim() || '*'
  return n.length <= 80 && NAME.test(n) && VERSION.test(v) ? { name: n, version: v } : undefined
}

function fromPackageJson(text: string): ManifestPackage[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  if (parsed === null || typeof parsed !== 'object') return []
  const record = parsed as Record<string, unknown>
  return ['dependencies', 'devDependencies', 'peerDependencies'].flatMap((key) => {
    const deps = record[key]
    if (deps === null || typeof deps !== 'object') return []
    return Object.entries(deps as Record<string, unknown>).flatMap(([name, version]) => {
      const found = typeof version === 'string' ? clean(name, version) : undefined
      return found === undefined ? [] : [found]
    })
  })
}

function fromRequirement(line: string): ManifestPackage | undefined {
  const match = /^([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?\s*([^;]*)/u.exec(line.trim())
  if (match === null) return undefined
  return clean(match[1]!, match[2]!.replace(/^==\s*/u, ''))
}

function fromRequirements(text: string): ManifestPackage[] {
  return text
    .split('\n')
    .map((line) => line.replace(/#.*/u, '').trim())
    .filter((line) => line !== '' && !line.startsWith('-'))
    .flatMap((line) => fromRequirement(line) ?? [])
}

function tomlSection(text: string, header: string): string[] {
  const lines = text.split('\n')
  const start = lines.findIndex((line) => line.trim() === `[${header}]`)
  if (start === -1) return []
  const end = lines.findIndex((line, i) => i > start && line.trim().startsWith('['))
  return lines.slice(start + 1, end === -1 ? undefined : end)
}

function fromPyproject(text: string): ManifestPackage[] {
  const project = tomlSection(text, 'project').join('\n')
  const list = /^dependencies\s*=\s*\[([^\]]*)\]/mu.exec(project)?.[1] ?? ''
  const pep621 = [...list.matchAll(/["']([^"']+)["']/gu)].flatMap(
    ([, spec]) => fromRequirement(spec!) ?? [],
  )
  return [...pep621, ...fromTomlTable(tomlSection(text, 'tool.poetry.dependencies'))].filter(
    (p) => p.name.toLowerCase() !== 'python',
  )
}

function fromTomlTable(lines: readonly string[]): ManifestPackage[] {
  return lines.flatMap((line) => {
    const plain = /^\s*([\w.-]+)\s*=\s*"([^"]*)"/u.exec(line)
    const table = /^\s*([\w.-]+)\s*=\s*\{.*\bversion\s*=\s*"([^"]*)"/u.exec(line)
    const match = plain ?? table
    return match === null ? [] : (clean(match[1]!, match[2]!) ?? [])
  })
}

function fromCargo(text: string): ManifestPackage[] {
  return ['dependencies', 'dev-dependencies'].flatMap((header) =>
    fromTomlTable(tomlSection(text, header)),
  )
}

const MANIFESTS: [string, (text: string) => ManifestPackage[]][] = [
  ['package.json', fromPackageJson],
  ['requirements.txt', fromRequirements],
  ['pyproject.toml', fromPyproject],
  ['Cargo.toml', fromCargo],
]

async function manifestPackages(reader: RepoReader): Promise<ManifestPackage[]> {
  const found: ManifestPackage[] = []
  for (const [path, parse] of MANIFESTS) {
    const text = await reader
      .read(path)
      .then((file) => file.text)
      .catch(() => undefined)
    if (text !== undefined) found.push(...parse(text))
  }
  const seen = new Set<string>()
  return found.filter((p) => !seen.has(p.name) && seen.add(p.name)).slice(0, MAX_PACKAGES)
}

export { manifestPackages }
export type { ManifestPackage }
