# Sidecar-owned learning state

Conversation and learning product state live in a sidecar-owned SQLite **learning store**, not in the gui. The desktop client is a projection plus transient stream/draft UI: it never keeps or resends caller-owned message history. This supersedes the earlier scaffold where the gui held an in-memory conversation and `POST /chat` accepted a full `messages` array.

## Reason

Standalone chats must survive app restart, appear in a sidebar, and delete cleanly. Putting that durability in the gui would fork two sources of truth and force every turn to resend the transcript. Hosting `@moko/learning` inside the sidecar process (mounted at composition root) keeps one writer next to the agent loop while the **Harness** package stays free of product code. Credentials stay in the separate **credential store**; learning rows never hold secrets.

## Considered Options

- **GUI-owned history (status quo)**: rejected. Restart loses chats; the wire re-sends the full transcript each turn; sidebar persistence would still need a second store.
- **Harness package embeds chat tables**: rejected. Product/learning vocabulary does not belong in the harness package; the sidecar process can host both modules without merging packages.
- **Sidecar-owned learning store (chosen)**: `@moko/learning` owns SQLite + migrations; HTTP exposes list/create/get/delete chats and `POST /chat` with `{ chatId, text }`. Path override `MOKO_LEARNING_STORE_PATH` mirrors the credential store's test/local seam.

## Consequences

- **Wire cutover**: `POST /chat` accepts `{ chatId, text }` for learner text and explicit `practice` and `feedback` actions. Legacy `messages` bodies are rejected. Stored `ChatMessage` is role-discriminated with epoch-ms `createdAt` and full assistant attribution (`provider`, `account`, `model`). A `practice` SSE frame announces the problem without its solution.
- **Atomic completed turns**: a successful turn commits user + assistant together before `done`; failed turns leave no phantom user row or provider artifact in the store.
- **Client model**: gui state is server projection + in-flight stream + draft input only.
- **Learning tools**: The sidecar offers only the learning tools valid for the current turn. It validates their results before saving and never replays tool arguments into a later provider request. An unfinished problem's prepared solution is not part of the webview projection or the model context.
- **Practice help**: Hint offers return only an identifier until accepted. Active-problem chat uses structured help instead of streaming prose. Accepted hints and clarifications become durable help events; classification is fixed when the response is submitted.
- **Hard to reverse**: once clients drop local history, restoring caller-owned transcripts would break persistence and the sidebar contract.

Store writes for the messages and structured effects are atomic. A turn runner commits before emitting its terminal success frame: a client that stops reading at `done` must already be able to reload durable history. The sidecar serializes same-chat turns to avoid having them assemble on stale history; the GUI does not assume an optimistic message was committed after a failed stream.

The GUI invalidates in-flight replies and reads when switching chats or starting a new turn so late completions cannot paint over the active chat. It replaces the selected chat and clears its draft, retry, and practice state only after the destination detail loads. Practice actions surface failures in route state rather than rejecting to hint buttons that do not await them. Teaching checks persist the structured effect's question, not the assistant reply, which can also contain a streamed explanation.

The learning store takes a single write lock across schema migration, including the version read, so concurrent openers cannot apply the same step. SQLite cannot alter `CHECK` constraints in place: practice-table rebuilds must copy learner rows and preserve their references. The Project Focus migration is v10 after solution passage references (v9); append-only feedback corrections follow at v11. See [evidence disclosure](../../../learning/docs/adr/0001-project-only-approved-learning-evidence.md) and [Project source identity](../../../learning/docs/adr/0002-preserve-project-source-identity.md).

The learning store sets SQLite's busy timeout before the first lock-taking pragma so concurrent openers can wait. File-backed databases currently attempt private permissions; see [#112](https://github.com/usemoko/moko/issues/112) for the cross-platform guarantee.
