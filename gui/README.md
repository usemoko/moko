# Moko desktop

Run `pnpm dev` from the repository root to start the local agent and desktop app.
Use the sidebar to start a Standalone chat or create a Project. Review the
draft goal, path, and next step before creating a Project. Use its folder
menu to edit the plan or delete the Project and its chats.

In a Standalone chat, ask for a fresh problem or open Focus to start one.
Leave and resume to keep your draft, or submit to unlock the prepared
solution and get feedback in chat. Revealing the solution before submitting
does not count as an attempt.

The local sidecar saves Projects, chats, and practice across restarts,
separately from provider credentials. Connect a provider account and select
a model for teaching, practice feedback, and drafting Project plans.

## Development checks

From the repository root, run `pnpm ready` for formatting, linting, filename
validation, workspace type checks, tests, and builds. Run
`pnpm vp run -r check-types` for type checks alone.

The pre-commit hook checks staged formatting and linting, plus TypeScript
filenames across the repository. Run `pnpm lint:filenames` to check filenames alone.
