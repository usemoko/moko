# Style markdown prose from design tokens

Enable `@tailwindcss/typography` for its structure and spacing, but map its font family, sizes, colours, code, quote and table styles to the existing tokens, including the `.dark` variant. Chat prose takes the full column width, so the container needs `max-w-none`; the plugin's default `65ch` measure does not apply. Code blocks, tables and Mermaid diagrams are marked `not-prose` because those components own their styling.

Headings keep their literal `h1`–`h6` levels, with visual sizes capped below the page title. That preserves the author's structure but means a stray `#` can add another page-level heading to the accessibility outline; the duplication is accepted rather than rewriting model output. Verify the resulting heading outline and keyboard/focus behavior with screen-reader checks; visual size alone does not correct semantic hierarchy. Prose is base body size with `1.6` leading, and links use the accent colour.
