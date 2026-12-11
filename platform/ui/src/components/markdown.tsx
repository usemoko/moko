'use client'

import { cn } from 'cn'
import * as React from 'react'
import ReactMarkdown, { type Components, type Options } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import { defaultSchema } from 'rehype-sanitize'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'

import { resolveMarkdownLink } from '../lib/resolve-markdown-link'
import { MarkdownCodeBlock } from './markdown-code-block'
import { MarkdownErrorBoundary } from './markdown-error-boundary'
import { MermaidDiagram } from './mermaid-diagram'
import { SvgDiagram } from './svg-diagram'

interface MarkdownInlineChips {
  pattern: RegExp
  render: (match: string) => React.ReactNode
}

interface MarkdownProps {
  text: string
  streaming?: boolean
  className?: string
  inlineChips?: MarkdownInlineChips
  linkCallbacks?: {
    openExternal?: (url: string) => void | Promise<void>
    navigate?: (path: string) => void | Promise<void>
  }
}

const markdownSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ['className', 'math-inline'] as const,
      ['className', 'math-display'] as const,
    ],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: ['http', 'https', 'mailto'],
    src: ['https'],
  },
}

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

type Pluggable = NonNullable<Options['rehypePlugins']>[number]

const CHIP_TAG = 'markdown-inline-chip'
const NO_CHIPS_INSIDE = new Set(['a', 'code', 'pre'])

function splitText(value: string, pattern: RegExp): HastNode[] {
  const nodes: HastNode[] = []
  const global = new RegExp(
    pattern.source,
    pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`,
  )
  let last = 0
  for (const match of value.matchAll(global)) {
    const start = match.index
    if (start > last) nodes.push({ type: 'text', value: value.slice(last, start) })
    nodes.push({
      type: 'element',
      tagName: CHIP_TAG,
      properties: {},
      children: [{ type: 'text', value: match[0] }],
    })
    last = start + match[0].length
  }
  if (last < value.length) nodes.push({ type: 'text', value: value.slice(last) })
  return nodes
}

function insertChips(node: HastNode, pattern: RegExp): void {
  if (node.children === undefined) return
  if (node.type === 'element' && NO_CHIPS_INSIDE.has(node.tagName ?? '')) return
  node.children = node.children.flatMap((child) => {
    if (child.type === 'text' && child.value !== undefined) return splitText(child.value, pattern)
    insertChips(child, pattern)
    return [child]
  })
}

function rehypeInlineChips(options: { pattern: RegExp }) {
  return (tree: HastNode) => insertChips(tree, options.pattern)
}

function getText(children: React.ReactNode): string {
  return React.Children.toArray(children)
    .map((child) => {
      if (typeof child === 'string' || typeof child === 'number') return String(child)
      if (React.isValidElement<{ children?: React.ReactNode }>(child))
        return getText(child.props.children)
      return ''
    })
    .join('')
}

function MarkdownImage({ src, alt }: { src?: string; alt?: string }) {
  const [failed, setFailed] = React.useState(false)
  if (!src || !/^https:\/\//i.test(src) || failed) {
    return alt ? (
      <span role="img" aria-label={alt}>
        {alt}
      </span>
    ) : null
  }
  return (
    <img
      src={src}
      alt={alt ?? ''}
      loading="lazy"
      referrerPolicy="no-referrer"
      decoding="async"
      className="my-3 max-w-full rounded-md"
      onError={() => setFailed(true)}
    />
  )
}

function MarkdownLink({
  children,
  target,
  callback,
  external,
}: {
  children: React.ReactNode
  target: string
  callback: (target: string) => void | Promise<void>
  external: boolean
}) {
  const [failed, setFailed] = React.useState(false)
  return (
    <>
      <a
        href={target}
        rel={external ? 'noreferrer noopener' : undefined}
        onClick={(event) => {
          event.preventDefault()
          setFailed(false)
          void Promise.resolve(callback(target)).catch(() => setFailed(true))
        }}
      >
        {children}
      </a>
      {failed ? (
        <span role="status" className="text-meta">
          {' '}
          Could not open link.
        </span>
      ) : null}
    </>
  )
}

function Markdown({
  text,
  streaming = false,
  className,
  linkCallbacks,
  inlineChips,
}: MarkdownProps) {
  const components = React.useMemo<Components>(
    () => ({
      a({ href, children }) {
        if (!href) return <span>{children}</span>
        const resolved = resolveMarkdownLink(href)
        const callback =
          resolved?.kind === 'internal' ? linkCallbacks?.navigate : linkCallbacks?.openExternal
        if (!resolved || !callback) return <span>{children}</span>
        const target = resolved.kind === 'internal' ? resolved.path : resolved.href
        return (
          <MarkdownLink target={target} callback={callback} external={resolved.kind === 'external'}>
            {children}
          </MarkdownLink>
        )
      },
      code({ className: codeClass, children }) {
        return <code className={codeClass}>{children}</code>
      },
      img({ src, alt }) {
        return <MarkdownImage src={src} alt={alt} />
      },
      input({ type, checked }) {
        return type === 'checkbox' ? (
          <input type="checkbox" checked={checked} disabled aria-hidden="true" readOnly />
        ) : null
      },
      pre({ children }) {
        const code = React.Children.toArray(children).find(React.isValidElement)
        const codeProps =
          code && React.isValidElement<{ className?: string; children?: React.ReactNode }>(code)
            ? code.props
            : undefined
        const language = codeProps?.className?.match(/(?:^|\s)language-([^\s]+)/)?.[1]
        const value = getText(codeProps?.children ?? children)
        if (language?.toLowerCase() === 'mermaid' && !streaming) {
          return <MermaidDiagram source={value} />
        }
        if (language?.toLowerCase() === 'svg' && !streaming) {
          return <SvgDiagram source={value} />
        }
        return <MarkdownCodeBlock code={value} language={language} />
      },
      table({ children }) {
        return (
          <div className="not-prose my-4 min-w-0 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">{children}</table>
          </div>
        )
      },
      th({ children, scope, colSpan }) {
        return (
          <th
            scope={scope}
            colSpan={colSpan}
            className="border-b border-border px-3 py-2 font-semibold"
          >
            {children}
          </th>
        )
      },
      td({ children, colSpan }) {
        return (
          <td colSpan={colSpan} className="border-b border-border px-3 py-2 align-top">
            {children}
          </td>
        )
      },
      ...(inlineChips === undefined
        ? {}
        : {
            [CHIP_TAG]: ({ children }: { children?: React.ReactNode }) =>
              inlineChips.render(getText(children)),
          }),
    }),
    [inlineChips, linkCallbacks, streaming],
  )

  return (
    <MarkdownErrorBoundary text={text}>
      <div
        aria-live={streaming ? 'off' : undefined}
        className={cn('markdown-prose prose dark:prose-invert max-w-none text-body', className)}
      >
        <ReactMarkdown
          components={components}
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[
            rehypeRaw,
            [rehypeSanitize, markdownSchema],
            [rehypeKatex, { throwOnError: false, errorColor: 'var(--destructive)' }],
            ...(inlineChips === undefined
              ? []
              : [[rehypeInlineChips, { pattern: inlineChips.pattern }] satisfies Pluggable]),
          ]}
        >
          {text}
        </ReactMarkdown>
      </div>
    </MarkdownErrorBoundary>
  )
}

export { Markdown }
export type { MarkdownInlineChips, MarkdownProps }
