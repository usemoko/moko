# Agent

The package that owns the Claude chat harness: the agent loop, OAuth wiring, and the local HTTP API the desktop app talks to.

## Language

**Harness**:
The `@moko/agent` sidecar plus the loop assembly built on it — pi-agent-core's agent loop, pi-ai's OAuth wiring, and the localhost HTTP API — everything the desktop app needs to hold a Claude conversation, with no product code of its own.
_Avoid_: backend, server (ambiguous with `services/server`), agent (ambiguous with agent loop)

**Agent loop**:
pi-agent-core's turn cycle: accepts the conversation so far, streams assistant deltas, and yields a terminal event (done or error). One loop turn per user message; the harness owns its assembly.
_Avoid_: chat loop, runner, session (implies persistence the scaffold doesn't have)

**Claude credential**:
The OAuth tokens for claude.ai (access, refresh, expiry) obtained through pi's Anthropic OAuth flow. Distinct from the moko auth token — the better-auth session bearer that signs in to moko — even though both live in the OS keychain: the Claude credential is stored under the `claude-oauth` key, the moko auth token under `auth-token`. The sidecar holds the Claude credential in memory only; the webview is the keychain gateway that writes and reads it.
_Avoid_: token (ambiguous — the moko auth token is also a token), auth token, Claude token
