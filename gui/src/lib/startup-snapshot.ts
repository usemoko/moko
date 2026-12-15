import { AUTH_SNAPSHOT_KEY, CATALOG_SNAPSHOT_KEY, HOME_PREPAINT_KEY } from './boot-markers'

const BUILD = import.meta.env.MOKO_BUILD ?? 'dev'

interface StoredSnapshot {
  build: string
  data: unknown
}

function isStoredSnapshot(value: unknown): value is StoredSnapshot {
  return (
    typeof value === 'object' &&
    value !== null &&
    'build' in value &&
    typeof value.build === 'string' &&
    'data' in value
  )
}

function clearSnapshot(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    return
  }
}

function clearSignedInSnapshots(): void {
  for (const key of [AUTH_SNAPSHOT_KEY, CATALOG_SNAPSHOT_KEY, HOME_PREPAINT_KEY]) clearSnapshot(key)
}

function readSnapshot<T>(key: string, isValid: (data: unknown) => data is T): T | undefined {
  let raw: string | null
  try {
    raw = localStorage.getItem(key)
  } catch {
    return undefined
  }
  if (raw === null) return undefined
  try {
    const stored: unknown = JSON.parse(raw)
    if (isStoredSnapshot(stored) && stored.build === BUILD && isValid(stored.data)) {
      return stored.data
    }
  } catch {
    clearSnapshot(key)
    return undefined
  }
  clearSnapshot(key)
  return undefined
}

function writeSnapshot(key: string, data: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify({ build: BUILD, data }))
  } catch {
    return
  }
}

function isRecordList(value: unknown): value is { id: string }[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item: unknown) =>
        typeof item === 'object' && item !== null && 'id' in item && typeof item.id === 'string',
    )
  )
}

export { clearSignedInSnapshots, clearSnapshot, isRecordList, readSnapshot, writeSnapshot }
