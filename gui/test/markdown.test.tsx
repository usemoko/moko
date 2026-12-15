import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { Markdown } from '../../platform/ui/src/components/markdown'
import { resolveMarkdownLink } from '../../platform/ui/src/lib/resolve-markdown-link'
import { sanitizeSvg } from '../../platform/ui/src/lib/sanitize-svg'

afterEach(() => {
  cleanup()
})

describe('resolveMarkdownLink', () => {
  it('routes same-app paths with query and fragment intact', () => {
    expect(resolveMarkdownLink('/p/project-1?tab=sources#files')).toEqual({
      kind: 'internal',
      path: '/p/project-1?tab=sources#files',
    })
  })

  it('normalizes protocol-relative and accepts only safe external protocols', () => {
    expect(resolveMarkdownLink('//example.com/path')).toEqual({
      kind: 'external',
      href: 'https://example.com/path',
    })
    expect(resolveMarkdownLink('mailto:help@example.com')).toEqual({
      kind: 'external',
      href: 'mailto:help@example.com',
    })
    expect(resolveMarkdownLink('javascript:alert(1)')).toBeUndefined()
    expect(resolveMarkdownLink('data:text/html,unsafe')).toBeUndefined()
    expect(resolveMarkdownLink('https://user:pass@example.com')).toBeUndefined()
  })
})

describe('Markdown', () => {
  it('renders GFM task lists and math after sanitization, loading KaTeX on demand', async () => {
    const { container } = render(<Markdown text={'- [x] done\n\nInline $x^2$'} />)
    expect(screen.getByText('done')).toBeTruthy()
    expect(container.querySelector('input[type="checkbox"]')).toHaveProperty('disabled', true)
    await waitFor(() => expect(container.querySelector('.katex')).toBeTruthy())
  })

  it('strips raw HTML and renders unsafe links inertly', () => {
    const { container } = render(
      <Markdown text={'<script>alert(1)</script>\n\n[unsafe](javascript:alert(1))'} />,
    )
    expect(container.querySelector('script')).toBeNull()
    expect(screen.queryByRole('link', { name: 'unsafe' })).toBeNull()
    expect(screen.getByText('unsafe').tagName).toBe('SPAN')
  })

  it('sends validated links to the injected callbacks', () => {
    const navigate = vi.fn()
    const openExternal = vi.fn()
    render(
      <Markdown
        text={'[Project](/p/project-1?tab=sources#files) and [Docs](https://example.com)'}
        linkCallbacks={{ navigate, openExternal }}
      />,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Project' }))
    fireEvent.click(screen.getByRole('link', { name: 'Docs' }))
    expect(navigate).toHaveBeenCalledWith('/p/project-1?tab=sources#files')
    expect(openExternal).toHaveBeenCalledWith('https://example.com/')
  })

  it('allows HTTPS images and keeps non-HTTPS images inert', () => {
    const { container } = render(
      <Markdown
        text={'![remote](https://example.com/image.png) ![local](http://example.com/image.png)'}
      />,
    )
    expect(container.querySelectorAll('img')).toHaveLength(1)
    expect(container.querySelector('img')?.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(screen.getByRole('img', { name: 'local' })).toBeTruthy()
  })

  it('keeps unknown fenced languages as labeled plain code', () => {
    render(<Markdown text={'```made-up-language\nplain source\n```'} />)
    expect(screen.getByText('made-up-language')).toBeTruthy()
    expect(screen.getByText('plain source')).toBeTruthy()
  })

  it('keeps Mermaid as code while streaming and gates its renderer until completion', () => {
    const source = 'flowchart TD\nA-->B'
    const text = `\`\`\`mermaid\n${source}\n\`\`\``
    const { rerender, container } = render(<Markdown text={text} streaming />)
    expect(container.querySelector('figure svg')).toBeNull()

    rerender(<Markdown text={text} />)
    expect(container.querySelector('figure')).toBeTruthy()
  })

  it('shows the original Mermaid source when rendering fails', async () => {
    const text = '```mermaid\nnot a diagram\n```'
    render(<Markdown text={text} />)
    expect(await screen.findByText('Diagram could not be rendered.')).toBeTruthy()
    expect(screen.getByText('not a diagram')).toBeTruthy()
  })

  it('removes active content and foreignObject from Mermaid SVG', () => {
    const svg = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><style>.x{fill:red}</style><foreignObject><p>HTML</p></foreignObject><image href="https://evil.test/x.png" /><circle onclick="alert(1)" /></svg>',
    )
    expect(svg).toContain('<circle')
    expect(svg).not.toContain('<script')
    expect(svg).not.toContain('foreignObject')
    expect(svg).not.toContain('onclick')
    expect(svg).not.toContain('<style')
    expect(svg).not.toContain('href=')
  })

  it('draws an svg block as a sanitized diagram once streaming ends', () => {
    const text =
      '```svg\n<svg viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle cx="5" cy="5" r="4" onclick="alert(1)" /></svg>\n```'
    const { rerender, container } = render(<Markdown text={text} streaming />)
    expect(container.querySelector('figure svg')).toBeNull()

    rerender(<Markdown text={text} />)
    const svg = container.querySelector('figure svg')
    expect(svg?.querySelector('circle')).toBeTruthy()
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('[onclick]')).toBeNull()
  })

  it('shows the source when an svg block is not an svg', () => {
    render(<Markdown text={'```svg\n<p>not a drawing</p>\n```'} />)
    expect(screen.getByText('Diagram could not be rendered.')).toBeTruthy()
    expect(screen.getByText('<p>not a drawing</p>')).toBeTruthy()
  })

  it('strips disallowed raw HTML elements and style attributes', () => {
    const { container } = render(
      <Markdown
        text={
          '<iframe src="https://evil.test"></iframe><style>p{color:red}</style><form><input></form><p style="color:red">safe text</p>'
        }
      />,
    )
    expect(container.querySelector('iframe, style, form')).toBeNull()
    expect(container.querySelector('[style]')).toBeNull()
    expect(screen.getByText('safe text')).toBeTruthy()
  })
})
