import DOMPurify from 'dompurify'

export function sanitizeMermaidSvg(svg: string): string {
  return DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['foreignObject'],
    FORBID_ATTR: ['onload', 'onclick', 'onerror'],
  }) as string
}
