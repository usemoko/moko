# Agent

The package that owns the provider chat harness: the agent loop, OAuth wiring, and the local HTTP API the desktop app talks to.

## Language

**Harness**:
The `@moko/agent` sidecar plus the loop assembly built on it — pi-agent-core's agent loop, pi-ai's OAuth wiring, and the localhost HTTP API — everything the desktop app needs to hold a provider conversation. The sidecar process also hosts the learning module (`@moko/learning`) beside the harness; the Harness package itself stays free of product/learning code.
_Avoid_: backend, server, agent (ambiguous with agent loop)

**Agent loop**:
pi-agent-core's turn cycle: accepts the conversation so far, streams assistant deltas, and yields a terminal event (done or error). One loop turn per user message; the harness owns its assembly. Conversation history for a turn is loaded by the sidecar from the **learning store**, not resent by the gui.
_Avoid_: chat loop, runner, session (implies a different persistence boundary)

**Credential store**:
The sidecar-owned SQLite store holding one row per provider account, the active model selection, and an account's persisted inability to receive **Project source** excerpts after a terminal provider refusal. The gui never touches credentials; it reads account state through the sidecar's HTTP API.

**Provider account**:
One signed-in account with a provider (an OAuth subscription or an API key), identified by email/org where the provider exposes them and by a non-secret key fingerprint for API keys; several accounts per provider are allowed. Referenced publicly by its account key — never by credential-store row id. A secret crosses the sidecar's HTTP seam exactly once, inward at login; it is never returned in any status/catalog/account response and never read back into the gui — the credential store is its only persistence.
_Avoid_: credential (the secret material), Claude credential

**Sign in with ChatGPT (SIWC)**:
An OpenAI OAuth provider account. Its model catalog comes from OpenAI `/v1/models` under that account's token. OpenAI API-key accounts use the provider-wide catalog; Codex is a separate provider.

**Active model selection**:
The global (provider, account, model) triple the sidecar applies to the next turn of any conversation. Persisted in the credential store, where it internally resolves the account to its credential row id (a persistence/turn-preparation handle only — every public reference, the HTTP selection triple included, uses the account key); switching takes effect on the next turn only, and each assistant message keeps the attribution of the selection that produced it.
_Avoid_: current model, chat model

**Learning store**:
The sidecar-owned SQLite store for the **learning record** (Projects, chats, messages, problems, attempts and feedback), separate from the **credential store**, with its own migration ladder. The gui reads and mutates it only through the sidecar HTTP API; `MOKO_LEARNING_STORE_PATH` overrides the on-disk path for tests and local mode.
_Avoid_: chat database, GUI conversation store, credential store
