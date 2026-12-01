# Moko desktop

Run `pnpm dev` from the repository root to start the local agent and desktop app.
Use the Standalone chats sidebar to start, reopen, or delete a chat. The
local sidecar saves chats across restarts, separately from provider
credentials. Connect a provider account and select a model to send a
message; no Moko account or hosted service is required.

## Development checks

From the repository root, run `pnpm ready` for formatting, linting, filename
validation, workspace type checks, tests, and builds. Run
`pnpm vp run -r check-types` for type checks alone.

The pre-commit hook checks staged formatting and linting, plus TypeScript
filenames across the repository. Run `pnpm lint:filenames` to check filenames alone.
