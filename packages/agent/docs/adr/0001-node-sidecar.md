# Localhost Node sidecar for the agent harness

`@moko/agent` runs as a local Node process — a sidecar bound to `127.0.0.1` speaking HTTP to the desktop app — rather than hosting the Claude chat loop inside the Tauri webview.

## Reason

pi's Claude OAuth flow needs a loopback callback server built on `node:http` to catch the browser redirect after claude.ai authorization. That API is unavailable in the Tauri webview, so the loop cannot run there at all; the gui cannot be anything more than a thin client. Running the harness as a plain Node sidecar (the repo toolchain already requires Node) also keeps `@moko/agent` UI-agnostic, so future surfaces (CLI, server, web) can reuse it unchanged.

## Considered Options

- **Webview-native loop with a custom stream function**: rejected. It only moves the streaming problem — the OAuth callback still needs `node:http` in the webview, which is exactly the piece that is missing. Revisit only if the webview ever gains a real HTTP server; `@moko/agent`'s interface is deliberately shaped so this remains a drop-in replacement.
- **Drop pi for the raw Anthropic SDK**: rejected. It would mean hand-rolling subscription OAuth (authorize, PKCE, loopback callback, paste fallback, refresh-token rotation) before any learning can happen — the exact work the scaffold exists to avoid. pi-ai already implements the whole flow, and pi-agent-core supplies a tested agent loop on top.
- **Localhost Node sidecar (chosen)**: pi's documented operating environment, no fork or shim required. Cost: a second dev process to start alongside the gui dev server, and an HTTP channel to design around.

## Consequences

The channel is bound to `127.0.0.1` and carries **no authentication in v1** — it is localhost-only scaffolding, not a security boundary; anything on the machine can reach it. The sidecar is started manually as a dev process; Tauri-spawned sidecar lifecycle, bundling a Node runtime, and production packaging are out of scope. Credential custody moved with ADR 0002: the sidecar owns the SQLite credential store (plaintext, owner-only permissions), and the keychain holds only the moko auth token.

The HTTP surface is assembled by a single composition root, following the `services/server` convention: `createAgentServer(env)` constructs the per-process services once (the credential session and the login registry) from injected env, and `createApp(services)` mounts factory-created route handlers (health, chat SSE, and the full auth surface) that close over those services — no module-level singletons, no self-registering route modules. `src/index.ts` is a pure re-export hub over this root; there is no compatibility alias or second assembly path, and `AgentServices` carries only the services the handlers consume — injected env is not retained past construction.
