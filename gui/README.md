# Tauri + React + Typescript

This template should help get you started developing with Tauri, React and Typescript in Vite.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

## Development checks

From the repository root, run `pnpm ready` for formatting, linting, filename
validation, workspace type checks, tests, and builds. Run
`pnpm vp run -r check-types` for type checks alone.

The pre-commit hook checks staged formatting and linting, plus TypeScript
filenames across the repository. Run `pnpm lint:filenames` to check filenames alone.

## Rust command bindings

From the repository root, run `pnpm bindings:generate` to regenerate
`gui/src/lib/bindings.ts` after changing a Rust command. Commit the generated file.
Run `pnpm bindings:check` locally or in CI to compare the committed bindings
with a fresh export without modifying the file.

To add a command, annotate it with both `#[tauri::command]` and
`#[specta::specta]`, add it to the sole shell specta builder's command list,
and regenerate the bindings.
