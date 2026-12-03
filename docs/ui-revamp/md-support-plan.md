# Markdown Support for Chat

Status: agreed plan · Branch: `ui/md-support` (branched from `ui/revamp` at `866f655`) · Scope: `platform/ui` + `gui/`

Decisions are recorded as ADRs in `platform/ui/docs/adr/`:

- `0002-scope-markdown-to-assistant-chat.md` — surfaces and why the rest stay plain
- `0003-sanitize-model-markdown-in-the-ui.md` — pipeline, allowlist, links, streaming, fallback
- `0004-reuse-code-block-and-gate-mermaid.md` — code blocks, KaTeX, Mermaid
- `0005-style-markdown-prose-from-tokens.md` — typography plugin, tokens, width, headings

This document specifies how assistant messages become rich text: markdown, code, math and Mermaid. It is the implementation contract for the branch, not a proposal. It follows the chat direction already set in `revamp-plan.md`:

> Assistant messages: no bubble. Render them as prose at full column width with proper markdown: headings, lists, code blocks (the existing `code-block` with the highlighter), math if the backend emits it, and comfortable leading (1.6).
>
> The problem statement … supports markdown and math.

Practice markdown is deliberately out of scope for this branch (see §17).

---

## 1. Scope

| Surface                                                                                                        | Behaviour                                                                |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Assistant chat messages (`gui/src/components/conversation-view.tsx`)                                           | Rendered markdown, including the streaming message                       |
| Focus attempt inspect — **Feedback** and **Corrections** (`gui/src/components/focus-attempt-inspect-view.tsx`) | Rendered markdown (same model-authored strings as chat)                  |
| User chat messages                                                                                             | Unchanged plain text (`whitespace-pre-wrap`); the composer is plain text |
| Practice statement / solution / help                                                                           | Unchanged plain text (follow-up)                                         |
| Focus claims, next step, activity text                                                                         | Unchanged plain text — prompts are JSON-only and forbid markdown         |
| Project goal                                                                                                   | Unchanged plain text — user-authored field                               |
| Source previews (file, PDF, URL)                                                                               | Unchanged plain text — chunked mixed content, not markdown-safe          |
| Notes / tool output / artifact viewer                                                                          | Do not exist in the product                                              |

Non-goals: markdown authoring or preview in the composer, footnotes styling beyond what GFM gives us, scroll anchoring for long replies, source-preview rendering.

---

## 2. Current state

- Chat renders plain text: user text in a bubble, assistant text in `<p className="… whitespace-pre-wrap">`, and the in-progress stream as a **bare text node** with no wrapper (`conversation-view.tsx:149–177`).
- No markdown, math, Mermaid or sanitizer dependency exists anywhere in the repo.
- `platform/ui` already ships a Shiki highlighter (`src/lib/highlighter.tsx`), an incremental streaming hook (`src/hooks/use-highlighted-code.ts`, ADR `platform/ui/docs/adr/0001-highlight-streaming-code-incrementally.md`) and a `CodeBlock` component with copy, language-agnostic header and a `CodeBlockContent` `wrap` prop. None of it is used by `gui` yet.
- Design system is Tailwind v4 CSS-first: tokens in `platform/ui/src/styles/globals.css`, type utilities `text-body` / `text-heading` / `text-title`, `--measure: 45rem`, `.dark` variant, no typography plugin and no `prose` styles.
- Streaming state is a growing string (`use-chat-state.ts`), appended per SSE `delta`; on `done` the reply becomes a normal `ChatMessage` and the chat refetches.
- There is no auto-scroll effect today, so markdown reflow will not fight a scroll-pin.
- Tests run only in `gui/test` (vitest + jsdom). `platform/ui` has no test runner.

---

## 3. Decisions

| #   | Decision           | Choice                                                                           |
| --- | ------------------ | -------------------------------------------------------------------------------- |
| 1   | Scope              | Display-side only; assistant messages + attempt-inspect feedback/corrections     |
| 2   | Raw HTML           | Allowed, but sanitized through an allowlist                                      |
| 3   | Streaming          | Progressive; incomplete constructs degrade gracefully                            |
| 4   | Feature set        | GFM + KaTeX math + Mermaid                                                       |
| 5   | Code blocks        | Syntax highlight, language label, copy, horizontal scroll, per-block wrap toggle |
| 6   | Links              | `http(s)`/`mailto` → OS browser; root-relative → router; dangerous schemes inert |
| 7   | Message actions    | Copy raw markdown                                                                |
| 8   | Math renderer      | KaTeX                                                                            |
| 9   | Mermaid            | Lazy-loaded, `securityLevel: 'strict'`, completed-only, DOMPurify-cleaned SVG    |
| 10  | User messages      | Plain text                                                                       |
| 11  | Component home     | `platform/ui`                                                                    |
| 12  | Code block         | Reuse `CodeBlock` + `useHighlightedCode`                                         |
| 13  | Sanitizer / images | GitHub-style allowlist; HTTPS images allowed                                     |
| 14  | Parser             | `react-markdown` + remark/rehype plugins                                         |
| 15  | Prose styling      | `@tailwindcss/typography`, fully mapped to design tokens; full column width      |
| 16  | Heading semantics  | Literal `h1`–`h6` (accepted risk, §15)                                           |
| 17  | Wrap toggle        | Per block, default off, no persistence                                           |
| 18  | Math during stream | Live                                                                             |
| 19  | Bundle             | Mermaid lazy; KaTeX eager                                                        |
| 20  | Copy placement     | Hover/focus toolbar at the assistant message corner                              |
| 21  | Render failures    | Visible source fallback                                                          |
| 22  | Tests              | Manual verification only                                                         |
| 23  | Internal links     | Any root-relative path goes to the router                                        |

---

## 4. Architecture

### 4.1 Component

New: `platform/ui/src/components/markdown.tsx`

```ts
interface MarkdownProps {
  text: string
  streaming?: boolean
  className?: string
  onOpenExternal?: (url: string) => void
  onNavigate?: (path: string) => void
}
```

The component is framework-decoupled: it must **not** import Tauri, the opener plugin or TanStack Router. `gui` injects behaviour through the two callbacks. Without callbacks, links render as inert text.

New supporting components in `platform/ui/src/components`:

- `markdown.tsx` — parser + element mapping.
- `markdown-code-block.tsx` — fenced code: label, copy, wrap toggle, highlighter.
- `mermaid-diagram.tsx` — lazy Mermaid render, sanitized SVG, fallback.
- `copy-button.tsx` — generic copy button extracted from `CodeBlockCopyButton` (check icon for 2 s, `aria-live` confirmation); `CodeBlockCopyButton` re-exports/uses it so behaviour stays single-sourced.
- `markdown-error-boundary.tsx` — per-message fallback to raw text.

### 4.2 Pipeline

```
react-markdown
  remarkPlugins:  remark-gfm, remark-math
  rehypePlugins:  rehype-raw → rehype-sanitize (extended default schema) → rehype-katex
```

Order matters: raw HTML is parsed, then sanitized, then KaTeX (which emits trusted markup after sanitization). Extend `rehype-sanitize`'s default schema instead of maintaining a partial schema from scratch. Preserve only the classes/attributes needed by `remark-math`/`rehype-katex` (including inline/display math classes), fenced-code language classes, GFM footnotes and task lists. Verify those nodes survive sanitization and render in the full pipeline. `rehype-katex` runs with `throwOnError: false` and `errorColor: 'var(--destructive)'`.

### 4.3 Element mapping

| Node                | Renderer                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| `pre`               | `MarkdownCodeBlock` — extracts `language-*` from the child `code` element and its text; delegates below |
| `code` (inline)     | `text-sm` mono chip, token colours                                                                      |
| `a`                 | `resolveLink()` then `onNavigate` / `onOpenExternal`; otherwise inert                                   |
| `img`               | HTTPS only, `loading="lazy"`, `referrerPolicy="no-referrer"`, `decoding="async"`, `max-w-full`          |
| `table`             | Wrapped in `overflow-x-auto` with prose table styles                                                    |
| `input` (task list) | Rendered, `disabled`, `aria-hidden`; the item text carries meaning                                      |
| `h1`–`h6`           | Literal levels, styled by prose (§9)                                                                    |
| `mermaid` fence     | `MermaidDiagram` when `streaming === false`, code block while streaming                                 |

### 4.4 Files

**Add (`platform/ui`):** `components/markdown.tsx`, `components/markdown-code-block.tsx`, `components/mermaid-diagram.tsx`, `components/copy-button.tsx`, `components/markdown-error-boundary.tsx`.

**Edit (`platform/ui`):** `components/code-block.tsx` (wrap button + optional label slot), `lib/highlighter.tsx` (language map), `styles/globals.css` (typography plugin, prose token mapping, KaTeX CSS), `package.json`.

**Edit (repo):** `pnpm-workspace.yaml` (catalog entries).

**Edit (`gui`):** `components/conversation-view.tsx` (markdown, copy toolbar, callbacks), `components/focus-attempt-inspect-view.tsx` (feedback/corrections), small `lib/open-external.ts` wrapper around `openUrl`.

---

## 5. Safety and sanitization

- `rehype-sanitize` with a GitHub-style allowlist:
  - **Block:** `p`, `br`, `hr`, `h1`–`h6`, `blockquote`, `ul`, `ol`, `li`, `pre`, `table`, `thead`, `tbody`, `tr`, `th`, `td`, `section`, `sup`, `sub`, `details`, `summary`.
  - **Inline:** `a`, `strong`, `em`, `del`, `code`, `img`, `input` (checkbox only).
  - **Attributes:** Extend the library default schema, then allow only required attributes: `href`, `title`, `alt`, `src`, `width`, `height`; code classes matching the supported math and `language-*` classes; the exact classes/attributes emitted for GFM footnotes and task lists; `type`/`checked`/`disabled` on checkbox input. Confirm the final schema against actual HAST emitted by the configured plugin versions; do not use a wildcard class or data-attribute allowance.
  - **Stripped:** `script`, `iframe`, `object`, `embed`, `style`, `form`, `svg` (outside Mermaid), `on*` handlers, `style` attributes.
- Protocols: `href` → `http`, `https`, `mailto`; `img src` → `https` only. `javascript:`, `data:`, `file:`, `vbscript:` are inert.
- Images: `loading="lazy"`, `referrerPolicy="no-referrer"`, `decoding="async"`; verify HTTPS image loading against the Tauri webview CSP and define a broken/blocked image fallback. The current Tauri config has `csp: null`; revisit this if CSP is tightened.
- Mermaid SVG: `mermaid.parse()` first, `securityLevel: 'strict'`, `htmlLabels: false`, then DOMPurify with the SVG profile before injection. `htmlLabels: false` keeps labels out of `foreignObject`, which DOMPurify's SVG profile would strip.
- The only `dangerouslySetInnerHTML` in the renderer is the post-DOMPurify Mermaid SVG.
- `MarkdownErrorBoundary` catches errors thrown while rendering and falls back to the raw text in a `<pre>`. It does not catch async rejections or event-handler errors; Mermaid must catch import, parse and render failures itself and keep the source visible.

---

## 6. Streaming

- The in-progress message renders through the same `<Markdown text={streamText} streaming />` rather than the current bare text node, so formatting does not jump on completion.
- Parsing is memoized on the accumulated string. This still reparses the full message for each changed delta. Measure update time and responsiveness with a long streamed reply containing code and math; if it exceeds the UI frame budget, add frame-aligned decimation and retain the latest full string for completion.
- Incomplete constructs rely on remark's normal behaviour: an unclosed fence renders as a code block, dangling `**` stays literal, a half-written table renders as a paragraph row. Acceptable transient states.
- Math renders live. Mermaid renders only after `done`; during streaming the fence is shown as code.
- Keep the existing `aria-label="Assistant is typing"` on the message container and the spinner only while `streamText` is empty.
- Keep the changing rendered message out of a repeatedly announcing live region. Provide a concise polite status for stream start/completion, and verify announcement behavior with a screen reader; do not announce the entire accumulated reply on every delta.

---

## 7. Code blocks

Reuse `CodeBlock` and `useHighlightedCode`; do not fork a markdown-only code component.

```tsx
<CodeBlock className="not-prose my-4">
  <CodeBlockHeader>
    <CodeBlockTitle>{label}</CodeBlockTitle>
    <CodeBlockActions>
      <CodeBlockWrapButton pressed={wrap} onPressedChange={setWrap} />
      <CodeBlockCopyButton value={code} />
    </CodeBlockActions>
  </CodeBlockHeader>
  <CodeBlockContent wrap={wrap}>{lines}</CodeBlockContent>
</CodeBlock>
```

- `label` is the fence info string (or `Text` when absent). Aliases resolve through the highlighter map (`js`, `ts`, `py`, `sh`, …).
- Unknown language → unhighlighted plain code, label preserved.
- Wrap toggle: per-block `useState(false)`, `aria-pressed`, `WrapText` icon; no storage.
- Extend `highlighter.tsx` with common missing languages: `rust`, `go`, `java`, `c`, `cpp`, `ruby`, `php`, `dockerfile`.
- The existing `CodeBlockContent` already implements `wrap` styling via `data-wrap`; only the button and header label are new.

---

## 8. Math and Mermaid

**Math** — `remark-math` + `rehype-katex`; `katex/dist/katex.min.css` imported once from `globals.css`. Eager bundle per decision 19. Invalid math renders its source in `--destructive` (`throwOnError: false`), which is the visible fallback.

**Mermaid** — dynamic `import('mermaid')` on the first completed diagram. Initialise once with `startOnLoad: false`, `securityLevel: 'strict'`, `htmlLabels: false`, and `themeVariables` mapped to background, foreground, muted, accent, line and font tokens. Re-render when `.dark` toggles (observe `document.documentElement`). A parse failure shows the original fence in a `CodeBlock` plus a muted "Diagram could not be rendered." line. The SVG is wrapped in a `figure` with an `sr-only` caption containing the diagram source.

---

## 9. Styling

- Enable the plugin in `globals.css`: `@plugin "@tailwindcss/typography";`.
- Assistant container: `prose max-w-none` plus a project-specific class (e.g. `markdown-prose`) for token overrides. `max-w-none` is required because the plugin defaults to a `65ch` measure; the chosen layout is full column width.
- Map the plugin to tokens, including `.dark`:
  - body: `--font-sans`, `text-body` size (`0.9375rem`) and `1.6` leading;
  - headings: `--font-sans`/600 for h1–h3 with descending sizes that never exceed `text-title`; don't let a chat `h1` visually outrank the page title;
  - `--foreground` for text, `--muted-foreground` for lead/figcaption, `--border` for rules, `--accent` for link underline/hover, `--muted` for blockquote/table striping;
  - inline code and pre: `--font-mono`, `--muted` background, `--border`.
- Mark code blocks, tables and Mermaid with `not-prose` where the component owns its own styling.
- Keep prose spacing (block margins) from the plugin; map sizes and colours only.

---

## 10. Links

`resolveLink(href)` returns one of:

| Input                                                                   | Result                                                                                                                      |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `http://…`, `https://…`, `mailto:…`, `//host/…` (normalised to `https`) | external → `onOpenExternal` (Tauri `openUrl`)                                                                               |
| same-app root-relative URL                                              | internal → `onNavigate` with pathname, query and fragment (TanStack Router; unmatched paths land on the router's not-found) |
| anything else, or no handler                                            | inert (rendered without click behaviour)                                                                                    |

Implementation notes:

- Resolve links against the app origin and accept only same-origin root-relative URLs for internal navigation. Preserve path, search and hash when invoking the router callback; pass the route target through the app's typed router integration and verify dynamic routes, query strings, fragments and not-found behavior. Reject protocol-relative URLs as internal paths; normalize `//host/…` to an HTTPS external URL only after validating its host.
- Render a real `<a href>` for status-bar preview and accessibility, call `event.preventDefault()` only when the relevant callback exists, and add `rel="noreferrer noopener"` for external links. If no callback exists or URL validation fails, render inert text rather than a clickable link with misleading behavior.
- `gui` wraps `openUrl` in `gui/src/lib/open-external.ts` and passes the router integration; callback failures must be caught and surfaced without breaking the message. `platform/ui` stays dependency-free.
- Sanitization already strips `javascript:`/`data:` URLs; `resolveLink` is defence in depth.

---

## 11. Message actions

- Copy-raw-markdown button at the assistant message's top-right, visible on `group-hover/message` and `focus-within`, matching the existing `AttributionLine` reveal pattern. Message container gets `relative`.
- Copies `message.text` verbatim via `navigator.clipboard.writeText`; check icon for 2 s; `aria-label="Copy message as Markdown"` plus an `aria-live="polite"` "Copied" region.
- No copy action in the attempt-inspect panel.

---

## 12. Focus attempt inspect

- Replace the `<p>` that renders `attempt.feedback.text` and the correction `<li>` bodies with `<Markdown text={…} />` (no streaming, no Mermaid expected).
- Leave Problem, Response and Help plain: Response is user-authored, and Problem/Help are outside this cut.
- Links in that panel use the same injected callbacks; code blocks get the same copy/wrap behaviour.

---

## 13. Failure behaviour

| Failure                   | Behaviour                                               |
| ------------------------- | ------------------------------------------------------- |
| Unsupported code language | Unhighlighted code, label kept                          |
| Invalid math              | Source rendered in `--destructive`                      |
| Invalid Mermaid           | Original fence + muted "Diagram could not be rendered." |
| Disallowed HTML           | Silently stripped by the sanitizer                      |
| Renderer throw            | Error boundary shows raw text in `<pre>`                |
| No link callbacks         | Links render inert                                      |

---

## 14. Verification checklist

Automate the allowlist, protocol resolution, math/GFM class preservation, Mermaid gating and Mermaid sanitize/failure cases in `gui/test`; keep the following Tauri checks manual for behavior that needs the real webview, OS opener or visual/accessibility inspection.

Run in the Tauri app, light **and** dark, at a wide window and at the ~320 px context-panel width.

**Markdown**

- [ ] Headings, bold/italic/strikethrough, nested lists, ordered lists, task lists, blockquote, horizontal rule
- [ ] GFM table (wide table scrolls inside the message, doesn't widen the column)
- [ ] Inline code and fenced code; label, copy (check icon), per-block wrap toggle
- [ ] Unknown fence language still renders as code with its label
- [ ] Autolinks and bare URLs

**Security**

- [ ] `<script>alert(1)</script>` renders nothing
- [ ] `<img src=x onerror=alert(1)>` renders no image, no alert
- [ ] `[x](javascript:alert(1))` and `[x](data:text/html,…)` are inert
- [ ] `<iframe>`, `<style>`, `<form>` and `style="…"` attributes are stripped
- [ ] HTTPS image renders with no referrer; `http:` image does not load
- [ ] Blocked or failed HTTPS image has a useful fallback; check against the current Tauri CSP
- [ ] Malicious Mermaid label/HTML does not inject markup

**Streaming**

- [ ] Text formats progressively; no flash of unstyled markdown on completion
- [ ] Unclosed fence stays a code block mid-stream; dangling `**` stays literal
- [ ] Math renders while streaming; Mermaid fence shows code until done, then renders
- [ ] Invalid Mermaid after completion shows source + note

**Links**

- [ ] `https://example.com` opens the OS browser, not the webview
- [ ] `/p/<projectId>` navigates in-app; a bogus `/nope` lands on not-found
- [ ] `mailto:` opens the OS handler
- [ ] Keyboard activation works; link focus ring is visible
- [ ] Root-relative paths preserve query and fragment; parameterized routes and unknown paths behave as expected

**Surfaces**

- [ ] Focus attempt inspect: feedback and corrections render; problem/response/help stay plain
- [ ] Copy-raw-markdown appears on hover **and** keyboard focus, and copies the source text
- [ ] Error boundary: force a renderer throw locally; the message still shows its text
- [ ] Async Mermaid import/render failure shows source; unmount/theme changes do not leave stale output or duplicate diagram IDs
- [ ] Screen reader receives stream start/completion without re-announcing the entire accumulated response on each delta; heading outline is understandable
- [ ] User messages remain literal (asterisks and backticks stay as typed)

---

## 15. Accepted risks

1. **Literal `h1`–`h6`.** A model emitting `#` adds a second `h1` to the document outline, which degrades screen-reader and document structure. Chosen deliberately; mitigated visually by capping prose heading sizes below the page title.
2. **Renderer security.** Sanitization, protocol filtering and Mermaid injection are security-sensitive. Keep automated tests for the schema and URL resolver in `gui/test`, and re-run the §14 manual security cases after changes that affect the renderer or its dependencies.
3. **Remote images.** HTTPS images make third-party requests from chat and attempt-inspect, exposing the reader's IP. Accepted in exchange for normal markdown image behaviour; `no-referrer` limits referrer leakage but does not hide the IP. Confirm webview CSP and failure behavior.
4. **Full column width.** Long lines in prose are harder to read than at `--measure`; code/tables are the only things the layout would otherwise constrain. Chosen deliberately.

---

## 16. Implementation sequence

Branch `ui/md-support` already exists off `ui/revamp`.

1. `docs(ui): add markdown support plan` — this file.
2. `chore(ui): add markdown dependencies and prose theme` — catalog + `@moko/ui` deps, typography plugin, token mapping, KaTeX CSS; record chosen catalog ranges and check the production bundle impact of eager KaTeX.
3. `feat(ui): render markdown with sanitization` — `Markdown`, extended default sanitize schema (including math/GFM classes), link resolution, error boundary, inline code, tables, images; add automated schema and URL-resolution coverage in `gui/test`.
4. `feat(ui): render markdown code blocks` — `MarkdownCodeBlock`, wrap button, language map additions, copy-button extraction.
5. `feat(ui): render math and mermaid` — KaTeX wiring, lazy `MermaidDiagram`, DOMPurify, completed-only gating, failure fallbacks.
6. `feat(gui): render chat as markdown` — assistant + streaming messages, copy toolbar, link callbacks, `open-external` wrapper.
7. `feat(gui): render attempt feedback as markdown` — inspect panel feedback/corrections.
8. `fix(gui): polish markdown edge cases` — whatever §14 turns up.

Dependencies (choose and record compatible catalog ranges when implementing; keep the lockfile authoritative): `react-markdown`, `remark-gfm`, `remark-math`, `rehype-raw`, `rehype-sanitize`, `rehype-katex`, `katex`, `mermaid`, `dompurify`, `@tailwindcss/typography`.

---

## 17. Follow-ups

- **Practice markdown:** the revamp plan promises markdown/math in the problem statement. It needs a practice prose variant alongside the serif `text-title` and its own width decision.
- **Automated tests:** sanitizer allowlist, protocol filtering, link routing, Mermaid gating and streaming degradation.
- **Source previews:** only after deciding how to un-chunk passages and detect markdown file kinds; PDF/URL/paste stay plain.
- **Footnotes:** currently whatever GFM emits; style them properly or leave.
- **Scroll anchoring:** if long replies while streaming turn out to jump, add a "follow stream unless the user scrolled up" rule.
