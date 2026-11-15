# Agent

The package that owns the provider chat harness: the agent loop, OAuth wiring, and the local HTTP API the desktop app talks to.

## Language

**Topic conversation**:
A learner's continuing tutoring conversation about one Topic, independent of Enrollment and the provider account or model used for individual turns. Each learner has at most one retained conversation per Topic; conversations from other Topics are not shared memory.
_Avoid_: session (ambiguous with sign-in or a running process), provider conversation (implies provider ownership), chat thread

**Conversation transcript**:
The learner-visible record of a Topic conversation, including submitted questions, answers, and the completion or interruption status of attempts. It is distinct from the context supplied to a model for a particular turn.
_Avoid_: model history (conflates the visible record with model input)

**Turn context**:
The grounding and selected conversation material supplied to a model for one tutoring turn. It may contain a derived summary rather than the full Conversation transcript.
_Avoid_: transcript (the learner-visible record), memory (implies complete or cross-topic recall)

**Topic grounding**:
The current published Topic content, learning objectives, and Roadmap position that anchor a tutoring turn. It is distinct from related Topic content, external resources, and the learner's Conversation transcript, and is not presumed infallible.
_Avoid_: knowledge base (implies a broader collection), memory (conflates content with conversation recall)

**Harness**:
The `@moko/agent` sidecar plus the loop assembly built on it — pi-agent-core's agent loop, pi-ai's OAuth wiring, and the localhost HTTP API — everything the desktop app needs to hold a provider conversation, with no product code of its own.
_Avoid_: backend, server (ambiguous with `services/server`), agent (ambiguous with agent loop)

**Agent loop**:
pi-agent-core's turn cycle: accepts the conversation so far, streams assistant deltas, and yields a terminal event (done or error). One loop turn per user message; the harness owns its assembly.
_Avoid_: chat loop, runner, session (implies persistence the scaffold doesn't have)

**Credential store**:
The sidecar-owned SQLite store holding one row per provider account plus the active model selection. The gui never touches credentials; it reads account state through the sidecar's HTTP API.
_Avoid_: keychain (the OS keychain holds only the moko auth token)

**Provider account**:
One signed-in account with a provider (an OAuth subscription or an API key), identified by email/org where the provider exposes them and by a non-secret key fingerprint for API keys; several accounts per provider are allowed. Referenced publicly by its account key — never by credential-store row id. A secret crosses the sidecar's HTTP seam exactly once, inward at login; it is never returned in any status/catalog/account response and never read back into the gui — the credential store is its only persistence.
_Avoid_: credential (the secret material), Claude credential

**Active model selection**:
The global (provider, account, model) triple the sidecar applies to the next turn of any conversation. Persisted in the credential store, where it internally resolves the account to its credential row id (a persistence/turn-preparation handle only — every public reference, the HTTP selection triple included, uses the account key); switching takes effect on the next turn only, and each assistant message keeps the attribution of the selection that produced it.
_Avoid_: current model, chat model
