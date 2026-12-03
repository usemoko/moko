export type ComposerTrigger = '@' | '$' | '/'

const triggers = /(?<!\S)(?:@"(?<path>(?:\\(?:[\s\S]|$)|[^"\\])*)"?|(?<kind>[@$/])\S*)/gu

export function triggerAt(text: string, start: number, end: number) {
  if (start !== end) return

  for (const match of text.matchAll(triggers)) {
    const from = match.index
    const to = from + match[0].length
    if (start <= from) return
    if (start > to) continue

    const path = match.groups?.path
    const kind = (match.groups?.kind ?? '@') as ComposerTrigger
    if (kind === '/' && text.slice(0, from).trim() !== '') return

    const query =
      path === undefined
        ? text.slice(from + 1, start)
        : path.slice(0, Math.max(0, start - from - 2)).replace(/\\(["\\])/gu, '$1')
    return { kind, query, from, to }
  }
}

export function mentionText(kind: ComposerTrigger, name: string): string {
  return kind === '@' && /[\s"\\]/u.test(name)
    ? `@"${name.replace(/[\\"]/gu, '\\$&')}"`
    : `${kind}${name}`
}

export function searchText(text: string): string {
  return text.normalize('NFC').toLowerCase()
}
