# Chat summaries and cross-chat context: what to store, what to retrieve, where to put it

**Date:** 2026-12-21
**Question:** How should Moko carry context between chats in a Project: stored summaries (rolling, on-demand, hierarchical), agent search tools, or pre-injected context? How should chats be grouped into threads, where should context sit for prompt caching, and how do privacy and prompt injection constrain cross-chat flow, especially across model accounts?
**Method:** Static reading of this repo (working tree on `feat/layered-paths` at `47e3401`, with uncommitted changes), plus first-party vendor docs, engineering posts, papers and source code fetched this session. Research only; no code changed.
**Verification legend:** ✅ fetched and read this session · 🔎 cited but not verified this session · 💭 inference.

---

## TL;DR

- **Vendors have mostly converged on a hybrid:** a small, stable, user-visible memory that is always in context, plus tools that search raw history just in time. Anthropic describes this "hybrid strategy" ✅[A1]. Claude.ai gives each Project its own memory and a past-chat search tool that only searches inside that Project ✅[A5]. ChatGPT separates "saved memories" from "reference chat history" ✅[O4]. Letta separates in-context memory blocks from archival and external stores ✅[L2].
- **Avoid summaries of summaries as the source of truth.** Errors made at lower levels "compound at each composition task" ✅[P2]. Keep raw messages as the source of truth, regenerate summaries from raw text, and let summaries only route the model to sources it then reads.
- **Prompt placement matters more than Moko currently allows.** Both Anthropic and OpenAI cache exact prefixes, and both say to put static content first and dynamic content last ✅[A3][O1]. Moko rebuilds the whole system prompt each turn from learner state (`packages/agent/src/routes/chat.ts:648-681`). Under Anthropic's tools → system → messages order, any change to it invalidates the cached message history ✅[A3]. 💭
- **Privacy gap found:** the planner's gist (`packages/agent/src/drafting/planning.ts:284-334`) reads learner messages from _every_ chat in the Project. It applies none of the cross-account filter that `project-chat-tools.ts:152-159, 306-314` enforces under ADR 0016. Learner text from chats held with account A can reach account B's model even when sharing is off. 💭 (code reading; not reproduced at runtime)
- **Recommendation (§7):** (1) fix the gist leak and route all cross-chat reads through one filtered gateway; (2) add an FTS5 index over messages and a per-chat "chat card" that is regenerated from raw text, never from older summaries; (3) treat threads as learner-confirmed labels proposed by the LLM, and add embeddings only later; (4) restructure the prompt into a stable prefix with a dynamic tail.

---

## 1. What Moko does today

| Aspect               | Fact                                                                                                                                                                                                                                            | Source                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Planner gist         | Learner-only messages from all chats in the Project that are not planning chats, newest first. Input is capped at 8000 chars (at least 800 per chat), output at 1200 chars / 400 tokens. Recomputed when planning starts and stored on the plan | `packages/agent/src/drafting/planning.ts:18-21, 284-334, 522-523`                                                                       |
| Gist prompt          | Asks the model to "name each thread" and summarize aim, prior work and constraints per thread                                                                                                                                                   | `planning.ts:44-50`                                                                                                                     |
| Sibling-chat tools   | `search_project_chats` (keyword overlap, ≤5 hits, 240-char snippets), `read_project_chat` (≤20 messages × 600 chars), `read_chats`                                                                                                              | `packages/agent/src/routes/chat/project-chat-tools.ts:5-12, 35-37`                                                                      |
| Cross-account filter | Without the global sharing setting, a chat is visible only if every reply in it came from the current provider and account. Hidden chats are counted and reported to the model                                                                  | `project-chat-tools.ts:152-159, 281-285, 306-329`; `packages/learning/docs/adr/0016-chats-shared-across-accounts-by-account-setting.md` |
| Gist filter          | No `chatSharing`/`heldWith` call anywhere in `packages/agent/src/drafting/`                                                                                                                                                                     | `grep` of `packages/agent/src/drafting/*.ts` 💭                                                                                         |
| System prompt        | Rebuilt per turn from mode, scope state, pending check, source excerpts, reused attempts and practice format                                                                                                                                    | `packages/agent/src/routes/chat.ts:648-681`                                                                                             |
| Cache breakpoints    | pi-ai 1.5.2 marks the system prompt and the last user message with `cache_control` on Anthropic                                                                                                                                                 | `packages/agent/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js:1114-1139, 1408-1428`                                 |

---

## 2. Storing chat summaries

| Approach                                     | How it works                                                                                                                                       | Cost                                                    | Staleness                                         | Drift risk                                                                                                                 | Who documents it                                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **On-demand** (Moko today)                   | Summarize raw chats when a consumer needs them                                                                                                     | Paid on every planning start, scales with chat count    | None at read time                                 | Low: always rebuilt from raw text                                                                                          | Anthropic's "your own summarizer" option ✅[A4]                                                            |
| **Rolling / incremental per chat**           | After each turn, or when a chat goes idle, update the chat's summary from the previous summary plus new messages                                   | Small and bounded per update. Can run in the background | Lags by one update                                | **Medium–high**: each update is a summary of a summary                                                                     | MemGPT "recursive summary" of evicted messages ✅[P1]. LangGraph/LangMem "background" formation ✅[L3][L4] |
| **Per-chat card, regenerated from raw text** | When a chat goes idle or reaches N new messages, regenerate its summary from the raw messages (or the last K messages plus the old card as a hint) | Medium. Can be batched                                  | Lags until regeneration                           | Low: every regeneration starts from the source                                                                             | 💭 (variant of above)                                                                                      |
| **Hierarchical** (chat → thread → project)   | Thread summaries are built from chat cards, and the project summary from thread summaries                                                          | Cheap reads                                             | Multiplies: a stale leaf makes every parent stale | **High**: errors "compound at each composition task, ultimately leading to large errors on the top-level task" ✅[P2 §6.1] | Wu et al. ✅[P2]. Clio builds cluster hierarchies but for aggregate analytics ✅[P3]                       |
| **Profile vs collection memory**             | One document edited in place, or many small records searched at runtime                                                                            | —                                                       | A profile tracks only the latest state            | Profile updates "can become error-prone as it grows". Collections risk over- or under-extraction ✅[L3][L4]                | LangGraph ✅[L3], LangMem ✅[L4]                                                                           |

**When to invalidate or refresh.** Primary sources give no fixed rule. What they do say:

- Anthropic's current consumer memory updates during chats, and on some plans also "reviews memory periodically in the background," merging duplicates and moving outdated lines under History. The legacy experience refreshed a synthesized summary "about every 24 hours" ✅[A5].
- LangGraph lists the tradeoff: hot-path writes add latency, while background writes must decide "how often" and risk leaving other threads without new context ✅[L3].
- ChatGPT warns that information derived from chat history "can change as ChatGPT updates what is most useful to remember" ✅[O4].

💭 For Moko, a content hash of the chat's message IDs is a cheap way to mark a summary stale. Regenerate when a chat has been idle for some time _and_ its hash changed, or lazily when a stale summary is about to be read.

**Drift in practice.** Wu et al. found the full-book summaries scored "significantly lower" than any of the individual decomposed tasks, because "errors accumulated at each depth" ✅[P2 §4]. Their limitations section also says the summaries "lack coherence" ✅[P2 §6.1]. Treat each summary as a cache of the raw messages, never as the record itself. Show it to the learner and let them edit it. Anthropic ✅[A5] and OpenAI ✅[O4] both expose their memory to users for viewing and editing.

---

## 3. Tools versus pre-injected context

### What first parties document

| System                           | Always-in-context memory                                                                                | Retrieved on demand                                                                                                    | Scope                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Anthropic context engineering    | CLAUDE.md-style files loaded up front                                                                   | glob/grep "just in time". Compaction. Structured note-taking. Sub-agents return 1–2k token summaries                   | — ✅[A1]                                                                                                                    |
| Anthropic memory tool            | Model views `/memories` first (system instruction is auto-added)                                        | File CRUD. App owns storage                                                                                            | App-defined path prefix. Docs require path-traversal validation ✅[A2]                                                      |
| Anthropic compaction             | —                                                                                                       | Server-side or own-summarizer compaction of older turns, can keep recent turns verbatim                                | Within one conversation ✅[A4]                                                                                              |
| Claude.ai memory and chat search | Per-project memory, stored as topics rather than a summary                                              | Chat search is RAG, "will appear as tool calls", with citations to source chats                                        | Searches stay inside the project. A project uses its own memory plus non-project memory, never another project's ✅[A5][A6] |
| ChatGPT                          | Saved memories, kept separate from chat history                                                         | "Reference chat history", which is derived and changes over time                                                       | Project-only memory is offered in some workspaces ✅[O4]                                                                    |
| OpenAI Responses                 | —                                                                                                       | `previous_response_id` chaining or the Conversations API. Earlier tokens are billed again on each request              | Per conversation ✅[O2]                                                                                                     |
| OpenAI compaction                | —                                                                                                       | `context_management.compact_threshold` or `/responses/compact`, which returns an **opaque, encrypted** compaction item | Per conversation ✅[O3]                                                                                                     |
| MemGPT / Letta                   | Core memory blocks (label, description, value, char limit, optional read-only, shareable across agents) | Recall storage holds every message and is searchable by function call. Archival memory is a vector store               | Blocks recommended under 50k chars and fewer than 20 per agent ✅[P1][L1][L2]                                               |
| LangGraph / LangMem              | Profiles                                                                                                | Collections searched at runtime. Namespaces such as `user_id`                                                          | Namespaced store ✅[L3][L4]                                                                                                 |

Two points matter for Moko:

- OpenAI's compaction items are provider-opaque ✅[O3], and Anthropic's compaction is provider-side ✅[A4]. Because Moko runs any provider, its cross-chat summaries must be its own plain text in SQLite, not a vendor artifact. 💭
- Anthropic's Contextual Retrieval post says a knowledge base under ~200k tokens can go straight into the prompt with caching, without retrieval ✅[A7]. Moko's per-Project chat volume may be small enough for this, but privacy filtering (§6) and the cache-invalidation problem (§5) still argue for retrieval. 💭

### Search options for local-first

| Option                                                      | Fit                                                      | Notes                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current in-memory keyword overlap (`project-chat-tools.ts`) | Works at small N                                         | No ranking model, no stemming, scans every chat on each call 💭                                                                                                                                                                                                           |
| **SQLite FTS5**                                             | Strong first step                                        | Built into SQLite. External-content tables kept in sync by triggers, with a caveat: triggers don't backfill, so run `'rebuild'`. `bm25()`/`rank` ordering with per-column weights. `snippet()`/`highlight()`. `porter` stemming and `trigram` substring tokenizers ✅[S1] |
| **sqlite-vec**                                              | Later, for semantic recall                               | `vec0` virtual tables with float, int8 and binary vectors, KNN via `MATCH … ORDER BY distance`, and metadata or partition-key columns (partition by project). Node binding exists. **"pre-v1, so expect breaking changes"** ✅[S2]                                        |
| Local embedding model                                       | Needed for sqlite-vec without sending text to a provider | Transformers.js runs feature-extraction pipelines on ONNX/WASM in the browser ✅[S3]. Node support was not confirmed from the page read 🔎                                                                                                                                |
| Hybrid BM25 + embeddings (+ rerank)                         | Best measured recall                                     | Anthropic: embeddings + BM25 cut retrieval failures 49%, and adding reranking cut them 67% (on their benchmark) ✅[A7]                                                                                                                                                    |

---

## 4. Clustering chats into threads

| Approach                                                                                                                                                                               | Pros                                                                                                                              | Cons                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **LLM labeling** (Moko's gist already "names each thread")                                                                                                                             | Needs no infrastructure. Labels are readable. Handles small N well                                                                | Labels aren't stable across runs. Re-labeling on every planning start can rename threads. Costs a call each time 💭                   |
| **Embeddings + clustering** (Clio: an LLM extracts a facet, the facet is embedded, k-means clusters it, an LLM names each cluster, and a hierarchy is built by k-means plus prompting) | Stable and cheap once embedded. Clio reports 94% reconstruction of ground-truth categories on 19,476 synthetic transcripts ✅[P3] | Built for aggregate analytics over many conversations. A Project has a handful of chats, which is too few for k-means to mean much 💭 |
| **LLM proposes, learner confirms, stored as a label**                                                                                                                                  | Stable identity. Learner stays in control, in line with "user can view/edit" memory at both vendors ✅[A5][O4]                    | Needs UI. Asks something of the learner                                                                                               |

**Overlap across Projects.** Claude.ai's design is a strict boundary: project chats never use another project's memory, and search stays inside the project ✅[A5][A6]. 💭 For Moko, keep the Project as the hard boundary and threads as soft labels inside it. When a chat in one Project matches another Project, _suggest_ a link or reuse to the learner rather than retrieving across Projects automatically. This mirrors how Moko already handles reuse confirmations per Project (ADR 0016 "Consequences").

---

## 5. Prompt caching and where context should sit

- **Anthropic:** the prefix order is `tools` → `system` → `messages`, and "changes at each level invalidate that level and all subsequent levels." Up to 4 breakpoints, a 20-block lookback, a default 5-minute TTL (or 1 hour at 2× write cost), writes at 1.25×, and reads at 0.1× (0.05× on Opus/Sonnet 5.5). Minimum cacheable length is 512–4,096 tokens depending on model. The docs say: put static content first and "place the breakpoint at the end of the static prefix, not on the varying block" ✅[A3].
- **OpenAI:** caching is automatic and needs an exact prefix match, with a minimum of 1,024 tokens on GPT-5.6 and later. The guidance is "Put stable developer instructions and shared reference material first." Cached reads cost 0.1× (0.05× on some models). Retention is at least 30 minutes, or up to 12 hours on request, on GPT-5.6 and later ✅[O1].
- **Position effects:** models use information at the start or end of a long context better than information in the middle ✅[P4]. Anthropic's context-rot framing makes the same point ✅[A1].

**Implication for Moko (💭).** Today the system prompt varies every turn (§1), and pi-ai puts a breakpoint on it. That means every turn writes a new system-level cache entry, and the cached message history behind it is invalidated. Adding a cross-chat summary to the system prompt makes this worse. A better layout:

1. `tools`, which must stay byte-identical. Avoid toggling tools per turn, because a tool change invalidates everything ✅[A3].
2. A stable system prefix: teaching policy, format rules, then a learner-confirmed Project memory and thread list that changes rarely. Put a breakpoint here.
3. The message history, with a breakpoint on the last stable message.
4. A dynamic tail (scope state, pending check, excerpts) as a trailing block in the current user turn.

Fetched sibling-chat text should arrive as tool results, so it lands in `messages` and the prefix stays intact.

---

## 6. Privacy, provenance and prompt injection

- **Cross-provider flow.** ADR 0016 sets the rule: reading another account's chat "would send their text to a provider that never saw it," so it is off by default. The planner gist does not apply this rule (§1). 💭 Summaries carry the same risk: a summary of a chat held with account A, shown to account B's model, is still A's content. Every derived artifact needs a provenance field (the source chat IDs and their accounts) and must pass the same filter at read time. 💭
- **Deletion propagation.** ChatGPT documents that deleting a chat "does not necessarily delete a separate saved memory created from that chat" ✅[O4]. 💭 Moko should cascade: deleting a chat invalidates every card or summary whose provenance includes it.
- **Vendor-side retention.** OpenAI Responses objects are stored for 30 days unless `store: false`, and Conversation objects have no such TTL ✅[O2]. 💭 Moko should keep cross-chat state local and avoid provider-side conversation storage.
- **Indirect prompt injection.** Retrieved content that the model treats as instructions can amount to "arbitrary code execution" over app behavior and API calls ✅[P5]. OWASP's mitigations include segregating and clearly marking untrusted content, least privilege, and human approval for privileged actions ✅[S4]. Chat content in Moko can include pasted web pages, code and documents. 💭 Wrap sibling-chat text and summaries as quoted data. Moko already labels some context "data, not instructions" (`planning.ts` `knownAbout`). Don't let the model write durable state from retrieved text without learner confirmation: the gist's intake step already asks the learner to confirm (`planning.ts` `INTAKE_SYSTEM_PROMPT`). CaMeL shows a stronger approach that separates control flow from untrusted data, at some cost to task completion (77% vs 84% on AgentDojo) ✅[P6]. That is heavier than Moko needs now. 💭
- **Memory as an attack surface.** Anthropic's memory-tool docs make the app responsible for stripping sensitive data, capping sizes, expiring stale files, and validating paths ✅[A2].

---

## 7. Recommendation shortlist for Moko

### Option 1: One filtered gateway for all cross-chat reads (do first; small)

**Build first:** a single `learning` function, such as `visibleSiblingChats(projectId, provider, account)`, that applies the ADR 0016 rule. Use it in `earlierChats` (the gist) and in `project-chat-tools.ts`. Add a provenance field (`sourceChatIds`, accounts) to the stored gist, and drop or regenerate the gist when the sharing setting or an underlying chat changes. This closes the leak found in §1.

### Option 2: FTS5 search plus per-chat cards regenerated from raw text (recommended core)

**Build first:** an FTS5 external-content table over chat messages, kept in sync by triggers, with a one-time `'rebuild'` ✅[S1]. Back `search_project_chats` with `bm25` ranking and `snippet()`. Then add a **chat card** (≤ ~400 chars: aim, what was done, open questions), regenerated from raw messages when a chat goes idle and its content hash has changed. Never build a card from an older card. The planner reads cards instead of re-flattening every chat, and uses tools to drill into raw text. This follows the hybrid pattern ✅[A1] and avoids summary-of-summary drift ✅[P2].

### Option 3: Learner-confirmed threads (after Option 2)

**Build first:** store a `thread` label on each chat. When planning, let the LLM propose labels from the chat cards (as the gist already does) and have the learner confirm or rename them, much as the intake step confirms facts today. Keep the Project as a hard boundary. When a thread looks like it overlaps another Project, suggest a link instead of retrieving across Projects ✅[A5]. Add sqlite-vec with a local embedding model only once Projects regularly hold dozens of chats, and pin a sqlite-vec version because it is pre-v1 ✅[S2].

### Option 4: Cache-friendly prompt layout (independent; measurable)

**Build first:** split `buildTeachingPrompt` output into a stable prefix (policy, format rules, confirmed Project memory) and a dynamic tail sent in the latest user turn. Confirm the cache effect with usage fields (`cache_read_input_tokens` on Anthropic, `cached_tokens` on OpenAI) before and after ✅[A3][O1]. Check whether pi-ai lets Moko place breakpoints itself. 🔎 (only the default placement was read)

---

## 8. Not verified / caveats

- The MemGPT abstract could not be quoted in full. Its definitions come from the HTML paper ✅[P1].
- The Claude.ai help article's plan eligibility differs between versions surfaced by search. The text used here is the live page fetched today ✅[A6].
- Node.js support in Transformers.js was not confirmed from the page read 🔎[S3].
- The planner privacy gap comes from reading the code, not from reproducing it at runtime. 💭
- No primary source gives a quantitative rule for refresh intervals of per-chat summaries. §2's triggers are inference. 💭
- The claim that the per-turn system prompt invalidates the message cache is inferred from Anthropic's invalidation hierarchy and pi-ai's breakpoint placement. It has not been measured. 💭

---

## Sources

- [A1] Anthropic, "Effective context engineering for AI agents" — https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents ✅
- [A2] Anthropic, Memory tool — https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool ✅
- [A3] Anthropic, Prompt caching — https://platform.claude.com/docs/en/build-with-claude/prompt-caching ✅
- [A4] Anthropic, Compaction overview — https://platform.claude.com/docs/en/build-with-claude/compaction ✅
- [A5] Anthropic, "Memory" announcement — https://claude.com/blog/memory ✅ (and help article [A6])
- [A6] Anthropic Help Center, chat search and memory — https://support.claude.com/en/articles/11817273 ✅
- [A7] Anthropic, "Introducing Contextual Retrieval" — https://www.anthropic.com/engineering/contextual-retrieval ✅
- [O1] OpenAI, Prompt caching — https://developers.openai.com/api/docs/guides/prompt-caching ✅
- [O2] OpenAI, Conversation state — https://developers.openai.com/api/docs/guides/conversation-state ✅
- [O3] OpenAI, Compaction — https://developers.openai.com/api/docs/guides/compaction ✅
- [O4] OpenAI Help Center, Memory FAQ — https://help.openai.com/en/articles/8590148-memory-faq ✅
- [L1] Letta, Memory blocks — https://docs.letta.com/guides/agents/memory-blocks ✅
- [L2] Letta, Context hierarchy — https://docs.letta.com/guides/agents/context-hierarchy ✅
- [L3] LangChain, Memory concepts (LangGraph) — https://docs.langchain.com/oss/python/concepts/memory ✅
- [L4] LangMem, Conceptual guide — https://langchain-ai.github.io/langmem/concepts/conceptual_guide/ ✅
- [P1] Packer et al., "MemGPT: Towards LLMs as Operating Systems" — https://arxiv.org/abs/2310.08560 (HTML: https://arxiv.org/html/2310.08560) ✅
- [P2] Wu et al., "Recursively Summarizing Books with Human Feedback" — https://arxiv.org/abs/2109.10862 (PDF §4, §6.1) ✅
- [P3] Tamkin et al. (Anthropic), "Clio: Privacy-Preserving Insights into Real-World AI Use" — https://arxiv.org/abs/2412.13678 (HTML: https://arxiv.org/html/2412.13678) ✅
- [P4] Liu et al., "Lost in the Middle" — https://arxiv.org/abs/2307.03172 ✅
- [P5] Greshake et al., "Not what you've signed up for: … Indirect Prompt Injection" — https://arxiv.org/abs/2302.12173 ✅
- [P6] Debenedetti et al., "Defeating Prompt Injections by Design" (CaMeL) — https://arxiv.org/abs/2503.18813 ✅
- [S1] SQLite, FTS5 — https://www.sqlite.org/fts5.html ✅
- [S2] sqlite-vec — https://github.com/asg017/sqlite-vec ✅
- [S3] Hugging Face, Transformers.js — https://huggingface.co/docs/transformers.js/index ✅ (Node support 🔎)
- [S4] OWASP GenAI, LLM01 Prompt Injection — https://genai.owasp.org/llmrisk/llm01-prompt-injection/ ✅
