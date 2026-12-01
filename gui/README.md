# Moko desktop

Run `pnpm dev` from the repository root to start the local agent and desktop app.
Use the sidebar to start a Standalone chat or create a Project. Review the
draft goal, path, and next step before creating a Project. Use its folder
menu to edit the plan, open Sources, or delete the Project and its chats.
Sources accepts pasted text, selected `.txt`, Markdown, and PDF files, and
public web page URLs. PDF text and scanned-page OCR stay on-device; review
partial extraction before adding it. Web pages are stored copies refreshed only
on demand. You can open, rename, replace, or remove a source without changing
past chats. Project chats can send relevant excerpts to an eligible provider
account after you confirm the first grounded turn to that account, or use
clearly labelled general help without excerpts.

In a Standalone chat, ask for a fresh problem or open Focus to start one.
Focus shows a dated recap and an optional next step when you return, and keeps
the stored recap available if a refresh fails. Use Get help to ask in chat
without losing your response draft. Clarifications keep a submission
independent; accepting a hint makes it assisted. If chat gives away the
solution, mark it as seen and try a fresh problem. Skipping practice stops
suggestions until you ask again. You can also leave and resume, or submit to
unlock the prepared solution and get feedback in chat.

The local sidecar saves Projects, chats, practice, and grounding confirmations
across restarts, separately from provider credentials. Connect a provider
account and select a model for teaching, practice feedback, and drafting
Project plans. Switching accounts or models keeps an unfinished problem, its
help history, and your response draft intact.

## Development checks

From the repository root, run `pnpm ready` for formatting, linting, filename
validation, workspace type checks, tests, and builds. Run
`pnpm vp run -r check-types` for type checks alone.

The pre-commit hook checks staged formatting and linting, plus TypeScript
filenames across the repository. Run `pnpm lint:filenames` to check filenames alone.
