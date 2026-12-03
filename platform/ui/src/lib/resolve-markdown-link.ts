export type ResolvedMarkdownLink =
  | { kind: 'external'; href: string }
  | { kind: 'internal'; path: string }

export function resolveMarkdownLink(href: string): ResolvedMarkdownLink | undefined {
  if (href.startsWith('//')) {
    try {
      const url = new URL(`https:${href}`)
      if (!url.hostname || url.username || url.password) return
      return { kind: 'external', href: url.href }
    } catch {
      return
    }
  }

  if (href.startsWith('/')) {
    try {
      const url = new URL(href, 'https://moko.invalid')
      if (url.origin !== 'https://moko.invalid') return
      return { kind: 'internal', path: `${url.pathname}${url.search}${url.hash}` }
    } catch {
      return
    }
  }

  if (/^https?:\/\//i.test(href)) {
    try {
      const url = new URL(href)
      if (!url.hostname || url.username || url.password) return
      return { kind: 'external', href: url.href }
    } catch {
      return
    }
  }

  if (/^mailto:/i.test(href)) {
    return { kind: 'external', href }
  }
}
