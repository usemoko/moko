# Web-grounded path drafting without flooding context

**Date:** 2026-12-16
**Question:** ([#203](https://github.com/usemoko/moko/issues/203), child of map [#195](https://github.com/usemoko/moko/issues/195)) How can drafting a layered **Suggested path** use current web sources, so it doesn't miss concepts or recommend stale material, without flooding the drafting call's context? Which search can the drafting call use, who pays, and what leaves the machine? How should freshness and authority be judged? What happens offline or when no account supports search? Scope update (2026-12-16): the path is now a prerequisite DAG of **Milestones**. The grounded pass proposes the prerequisite edges, and each milestone names the **Concept tags** it covers.
**Method:** Static reading of this repo at `325f6e9` (`packages/agent`, the vendored `@earendil-works/pi-ai@1.5.2` dist under `node_modules/.pnpm`, glossaries, earlier research notes) plus first-party provider docs and engineering posts fetched on 2026-12-16. Three live read-only GETs against public registries (endoflife.date, PyPI, npm). No code changed, no builds run.
**Verification legend:** ✅ fetched and read this session · 📄 from an earlier in-repo research note, not re-fetched · 🔎 cited but not verified this session · 💭 inference.

---

## TL;DR

- **Today's draft call can't search, and the harness can't easily give it search.** `draft_project` is a one-shot `completeSimple` call with only a function tool (`packages/agent/src/routes/projects.ts:26-94`). pi-ai 1.5.2 only turns function tools into request tools (`api/anthropic-messages.js:1490-1524`). Its stream parsers keep text, thinking and function calls, and **drop** hosted-search blocks and citations (`api/anthropic-messages.js:702-749`, `api/openai-responses-shared.js:378-439`). The one hook is `onPayload` (`types.d.ts:66-69`), which can add a hosted tool to the request body. The results and citations still come back invisible to Moko.
- **Hosted search exists on most API-key accounts, and the learner pays per search plus tokens.** Anthropic `web_search` costs $10 per 1,000 searches plus result tokens; `web_fetch` costs tokens only ✅. OpenAI Responses `web_search` costs $10 per 1,000 calls plus content tokens ✅. Gemini gives 5,000 free grounded requests a month on Gemini 3+, then $14 per 1,000 ✅. OpenRouter's Exa engine costs $0.007 a request ✅. xAI has a Responses `web_search` tool ✅, price not verified. Mistral's connector works only on the Conversations/Agents API ✅. For subscription accounts (ChatGPT/Codex, Kimi), no hosted search through a third-party client is documented 🔎.
- **Keep the context small with a separate research pass that returns a compact brief.** This is the pattern Anthropic's research system uses: subagents "condense", and a sub-agent "returns only a condensed, distilled summary of its work (often 1,000-2,000 tokens)" ✅. The research pass does the searching and submits a schema-forced `submit_brief`. The draft call sees only the brief, never raw results. Moko then checks each cited URL with its existing SSRF-safe fetcher (`packages/agent/src/routes/web-source.ts:514`).
- **Freshness comes from structured, free sources Moko can query itself, without a search engine.** Package registries and endoflife.date return current versions as JSON. Asked live today: Apache Spark's latest is 4.3.0 (2026-10-27), PyPI `pyspark` is 4.3.0 and npm `react` is 19.3.1 ✅. Only a technology name leaves the machine, never the goal text. Authority is ranked by source kind: official docs and release notes first, then current syllabi, and SEO pages last. Anthropic found that early agents "consistently chose SEO-optimized content farms over authoritative but less highly-ranked sources" ✅.
- **For the DAG, the brief carries concepts, prerequisite edges and their evidence.** Each edge cites a source or is marked as model-inferred. The draft call groups concepts into Milestones. Moko derives milestone edges from concept edges and rejects cycles, the way LearnHarness validates `plan_init` 📄.
- **Offline or without search, fall back gracefully.** Draft from model knowledge plus whatever registry facts are reachable. Label the path "not checked against current sources". Later, offer a source check as a normal **Path revision** proposal.
- **Recommendation:** a two-pass draft (research → brief → draft) behind a small `SearchRoute` seam. Use hosted search for Anthropic, OpenAI and Gemini API-key accounts first. Use Moko-side registry and official-docs lookups as a floor that works for every account. Don't add a Moko-paid or BYO-key search API in v1. Details in §6.

---

## 1. How drafting and the harness work today

| Aspect                      | Fact                                                                                                                                                                                                           | Source                                                                                                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Draft call                  | Separate one-shot call; system prompt forbids other tools ("Do not browse files, run commands, or use any other tool"); single `draft_project` function tool; result validated with arktype                    | `packages/agent/src/routes/projects.ts:26-34`, `:75-117`                                                                   |
| Inputs                      | Goal, optional title hint, and the learner's Stated profile entries only                                                                                                                                       | `projects.ts:66-73`, `:170-173`                                                                                            |
| Account                     | Uses the app-wide **Selected provider account** through `prepareTurn`; drafting refuses with 401/409/502 if there's no account, no selection or no catalog                                                     | `projects.ts:153-162`; `packages/agent/src/session/turn.ts:34-79`                                                          |
| Who receives the goal       | The selected provider, on every draft. No consent step is needed for goal text; consent (**Grounding confirmation**) covers **Project source** excerpts only                                                   | `docs/learning/GLOSSARY.md:36-42`                                                                                          |
| Grounding-eligible accounts | Hard-coded allowlist: ChatGPT OAuth (`openai`, `openai-codex`) and `kimi-coding` API key, each with a training/data note                                                                                       | `packages/agent/src/grounding/policy.ts:11-28`                                                                             |
| Registered providers        | Subscriptions: `anthropic`, `openai-codex`, `kimi-coding`. API keys: `openai`, `openrouter`, `groq`, `deepseek`, `xai`, `google`, `mistral`, `together`. The `anthropic` provider also accepts stored API keys | `packages/agent/src/provider/factories-subscription.ts:1-5`, `factories-apikey.ts:1-19`; pi-ai `providers/anthropic.js:19` |
| Anthropic OAuth             | Judged **not permitted** for the release under Anthropic's terms                                                                                                                                               | 📄 `docs/research/2026-11-15-desktop-provider-auth-assessment.md:16`, `:103-107`                                           |
| Moko's own web fetch        | `fetchWebSource(url)`: public-IP-only DNS pinning, max 5 redirects, 2 MiB body, 20 s timeout, sign-in-wall detection, HTML main-text extraction; used for URL **Project sources**                              | `packages/agent/src/routes/web-source.ts:15-18`, `:142-263`, `:514`; `routes/project-sources.ts:230`, `:433`               |

### 1.1 What pi-ai 1.5.2 can and can't carry

- **Tools in:** `convertTools` maps every Moko tool to `{ name, description, input_schema }`. It has no path for Anthropic server-tool types such as `web_search_20250305` (`api/anthropic-messages.js:1490-1524`). On OAuth tokens it renames tools that match Claude Code names, `WebSearch` among them (`:55-80`, "Stealth mode").
- **Blocks out:** the Anthropic stream handler opens slots only for `fallback`, `text`, `thinking`, `redacted_thinking` and `tool_use` (`:702-749`). `server_tool_use`, `web_search_tool_result` and `citations` deltas fall through. The OpenAI Responses handler keeps only `message`, `reasoning`, `function_call` and `custom_tool_call` items (`api/openai-responses-shared.js:378-439`). `web_search_call` items and `url_citation` annotations are lost. In outbound history, `annotations` is always `[]` (`:257`).
- **`pause_turn`** maps to a plain stop ("Stop is good enough -> resubmit", `api/anthropic-messages.js:1537`). Resuming a paused search turn means sending back the encrypted result blocks unchanged ✅, and pi-ai hasn't kept them. So a hosted-search call through pi-ai has to finish in one request.
- **Escape hatch:** `onPayload(payload, model)` can replace the provider payload before it's sent (`types.d.ts:66-69`). It's called in the Anthropic, OpenAI Responses and Codex adapters (`api/anthropic-messages.js:632`, `api/openai-responses.js:141`, `api/openai-codex-responses.js:179`). Moko doesn't use it today (no hits under `packages/agent/src`).
- **Google:** no `googleSearch` tool appears in `api/google-*.js` (grep found nothing).

💭 Practical consequence: through pi-ai, Moko can **switch hosted search on** (inject the tool via `onPayload`) but can't **read** what was searched or cited. The model must therefore report its sources in Moko's own function-call arguments (§4). Alternatively, Moko calls the provider HTTP API directly for the research pass. That's the same move LearnHarness made when it ran background research as its own job 📄 (`docs/research/2026-11-30-learnharness-teaching-practice-learner-state.md:100`).

---

## 2. Search options: cost, who pays, privacy

### 2.1 Provider-hosted search through the learner's Provider account

| Provider (Moko route)                           | Tool                                                                                                                                                                                                   | Price                                                                                                                                                                                                                                                                                         | Context controls                                                                                                                                                                                                     | Citations / sources                                                                                                                                                                              | Notes                                                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| **Anthropic** (API key; OAuth not permitted 📄) | `web_search_20250305` / `_20260209` / `_20260318`; `web_fetch_20250910`…`_20260318`                                                                                                                    | Search: "**$10 USD per 1,000 searches**, plus standard token costs"; "Search results count as input tokens, both while Claude keeps searching within a turn and in later conversation turns". A failed search isn't billed. Fetch: "**no additional charges** beyond standard token costs" ✅ | `max_uses`; `allowed_domains`/`blocked_domains`; **dynamic filtering** (20260209+) lets Claude "write and run code that filters the search results before they reach the context window"; fetch `max_content_tokens` | Always-on `web_search_result_location` citations with `cited_text` ≤150 chars; each result has `page_age` ✅                                                                                     | An org admin can disable it (400). Fetch can only open URLs already in context; there's a data-exfiltration warning ✅         |
| **OpenAI** (API key)                            | Responses `web_search` (`web_search_preview` is legacy)                                                                                                                                                | "$10.00 / 1k calls", search content tokens billed at model rates. For mini models: "a fixed block of 8,000 input tokens per call" ✅                                                                                                                                                          | `filters.allowed_domains`/`blocked_domains` (≤100); `search_context_size` low/medium/high; `return_token_budget` default/unlimited; top-level `max_tool_calls` shared by all built-in tools ✅                       | `url_citation` annotations; `include: ["web_search_call.action.sources"]` returns "the complete list of URLs the model consulted"; inline citations must show "as prominent, clickable links" ✅ | `external_web_access: false` gives cache-only mode ✅                                                                          |
| **ChatGPT plan** (`openai-codex` OAuth)         | The Codex CLI has `web_search = "cached" \| "live" \| "disabled"`, default cached ("an OpenAI-maintained index") 🔎 search snippet of [Codex config](https://developers.openai.com/codex/config-basic) | Plan allowance                                                                                                                                                                                                                                                                                | n/a                                                                                                                                                                                                                  | n/a                                                                                                                                                                                              | Whether the Codex backend honours a hosted `web_search` tool from a third-party client isn't documented 🔎. Don't depend on it |
| **Google Gemini** (API key)                     | Grounding with Google Search                                                                                                                                                                           | Gemini 3+: "5,000 free search requests per month … then $14 per 1,000 requests", capped at 1,500/day. 2.5 Flash-Lite: $35 per 1,000 grounded prompts after 1,500 RPD ✅                                                                                                                       | n/a                                                                                                                                                                                                                  | (grounding metadata; not read this session)                                                                                                                                                      | The free tier is marked "Used to improve our products" for several models; paid tiers "No" ✅                                  |
| **xAI** (API key)                               | Responses `web_search`                                                                                                                                                                                 | Not stated on the tools page ✅ (price 🔎)                                                                                                                                                                                                                                                    | `allowed_domains`/`excluded_domains`, max 5 each ✅                                                                                                                                                                  | `citations` with URLs ✅                                                                                                                                                                         |                                                                                                                                |
| **OpenRouter** (API key)                        | `:online` / `web` plugin / `openrouter:web_search` server tool                                                                                                                                         | Exa: "$0.007 per request" (≤10 results); Parallel from $0.001; Perplexity $0.005; native passes the provider's price through ✅                                                                                                                                                               | `max_results` (default 5), `include_domains`/`exclude_domains` ✅                                                                                                                                                    | `url_citation` annotations with `content` ✅                                                                                                                                                     | "Using web search will incur extra costs, even with free models" ✅                                                            |
| **Mistral** (API key)                           | `web_search` / `web_search_premium` connectors                                                                                                                                                         | Not stated ✅                                                                                                                                                                                                                                                                                 | n/a                                                                                                                                                                                                                  | `tool_reference` chunks ✅                                                                                                                                                                       | "aren't supported in the Chat Completions API" ✅                                                                              |
| Groq, DeepSeek, Together, Kimi                  | not researched                                                                                                                                                                                         |                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                                                      |                                                                                                                                                                                                  | Treat as "no hosted search" until shown otherwise                                                                              |

**Who pays:** always the learner, on the selected account's bill or plan allowance. Moko adds no cost of its own.

**Privacy:** the goal already goes to this provider on every draft (§1). Hosted search adds model-written search queries, run by the provider or its search partner under the provider's terms. The recipient is the same, so no new party is involved. With Anthropic fetch, "Website publishers might retain request data (such as fetched URLs and request metadata)" ✅.

### 2.2 Search the SDK exposes itself

None. pi-ai 1.5.2 and pi-agent-core 1.5.2 ship no web-search tool (grep for `web_search`/`websearch` finds only the Claude Code name list and an OpenRouter cost type, §1.1). 📄 Earlier research describes pi as a coding-agent SDK whose tools are yours to supply (`docs/research/2026-11-12-pi-vs-opencode-sdk.md:59`, `:71`).

### 2.3 A search API Moko calls itself

| API                            | Price                                                                 | Free allowance                  | Note                                                    |
| ------------------------------ | --------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------- |
| Brave Search                   | "$5.00 per 1,000 requests", prepaid, card required ✅                 | "$5 every month" of credit ✅   | Zero data retention is mentioned only for Enterprise ✅ |
| Tavily                         | $0.008 per credit pay-as-you-go; basic search 1 credit, advanced 2 ✅ | 1,000 credits/month, no card ✅ | Also has an Extract endpoint (1 credit per 5 URLs) ✅   |
| Exa (via OpenRouter's pricing) | $0.007 per request ✅                                                 |                                 |                                                         |

💭 Each option is either **Moko-paid** (a Moko key embedded in a desktop app, which needs a proxy to keep the key secret, plus abuse limits and a billing relationship), or **BYO-key** (another signup for the learner). Either way it adds a **new third party** that receives queries derived from the goal. That would need its own disclosure, like the training notes in `grounding/policy.ts:15-27`. Not worth it for v1.

### 2.4 Structured lookups that need no search engine

Live GETs on 2026-12-16 ✅:

- `https://endoflife.date/api/v1/products/apache-spark/`: release `4.3`, latest `4.3.0` dated 2026-10-27, `isMaintained: true`, plus the release-notes link and `releasePolicy` URL. 4.2 and 4.1 are listed with EOL dates.
- `https://pypi.org/pypi/pyspark/json`: `info.version` = `4.3.0`.
- `https://registry.npmjs.org/react/latest`: `version` = `19.3.1`.

These answer "Spark 3 or 4?" deterministically and for free. Only the technology name leaves the machine. They can run through `fetchWebSource`-style SSRF guards, or a small JSON variant of it. Official docs pages (once a URL is known) can be read the same way.

---

## 3. Keeping context small: separate research pass vs inline search

| Approach                                            | Context cost in the draft call                                                                                                                                                     | Fit for Moko                                                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Inline**: give `draft_project` hosted search      | Every result's tokens sit in the draft call's context ("Search results count as input tokens … in later conversation turns" ✅). Dynamic filtering helps on Anthropic 4.6+ only ✅ | Poor. pi-ai can't see or replay results (§1.1). The structuring task competes with reading                   |
| **Separate research pass → brief**                  | Draft call gets ~1–2k tokens of brief                                                                                                                                              | Good. Matches the prior art below. Works with any search route, including none                               |
| **Multi-agent fan-out** (lead + parallel subagents) | Smallest per-agent context, but "about 15× more tokens than chats" ✅                                                                                                              | Overkill for a 1-goal draft. Anthropic says simple fact-finding needs "just 1 agent with 3-10 tool calls" ✅ |

Prior art supporting the separate pass:

- Anthropic's research system: "The essence of search is compression"; subagents "condense the most important findings"; effort is scaled to the query; agents "start with short, broad queries … then progressively narrow focus"; a separate CitationAgent attributes claims afterwards; outputs are stored externally with "lightweight references" to avoid a "game of telephone" ✅ ([post](https://www.anthropic.com/engineering/multi-agent-research-system)).
- Anthropic context engineering: a sub-agent "returns only a condensed, distilled summary of its work (often 1,000-2,000 tokens)". Keep "lightweight identifiers (… web links …)" and load just in time. Context rot: recall "decreases" as the window grows ✅ ([post](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)).
- OpenAI: long multi-search runs go in background mode. `max_tool_calls` caps all built-in tools together. "run public web search and private MCP lookups in separate requests" ✅ ([guide](https://developers.openai.com/api/docs/guides/deep-research)).
- LearnHarness: planning "may dispatch background `research` to verify the field"; research is a background job delivered back by marker; "a wrong model solution grades the learner against a lie" 📄 (`2026-11-30-learnharness-…md:72`, `:100`).
- Moko's own note: wrong plans ("hallucinated prerequisites, stale APIs") are the top planning risk. The proposed mitigation is grounding and learner-reviewed revisions 📄 (`docs/research/2026-12-12-goal-first-curriculum-planning.md:144`).

---

## 4. Brief shape, including the prerequisite DAG

💭 The research pass ends with one schema-forced function call. Function tools survive pi-ai (§1.1), so the brief arrives intact even when native citations are dropped. Suggested shape, about 2k tokens at most:

```ts
type PathBrief = {
  checkedAt: string // ISO date of the pass
  grounding: 'web' | 'registry-only' | 'none'
  sources: {
    // ≤ 12, numbered for reference
    id: number
    url: string
    title: string
    kind: 'official-docs' | 'release-notes' | 'registry' | 'syllabus' | 'other'
    pageDate?: string // page_age / release date when known
  }[]
  versions: { tech: string; current: string; released?: string; sourceId: number }[]
  concepts: {
    // ≤ ~20, mirrors the Concept tag soft cap
    tag: string // proposed Concept tag name, reusing scope tags if given
    why: string // ≤ 1 line: why the goal needs it
    sourceIds: number[]
  }[]
  requires: {
    // prerequisite edges between concepts
    from: string
    to: string // `to` requires `from`
    basis: { sourceIds: number[] } | 'model' // cited, or explicitly model-inferred
  }[]
  cautions: string[] // e.g. "API X removed in 4.0", "tutorials mostly target 3.x"
}
```

How Moko uses it:

1. **Validate before drafting (Moko code, not model).** Drop concepts and edges whose ids don't resolve. Reject cycles in `requires`, the same as LearnHarness's `createTree` duplicate/missing-endpoint/self-loop/cycle checks 📄. Apply a transitive reduction so the draft sees a sparse graph. Fetch each `sources[].url` with `fetchWebSource` (a HEAD-equivalent is enough). Drop unreachable or sign-in-walled ones, and turn edges that lose all sources into `'model'`. This replaces the native citations pi-ai drops, and it guards against invented URLs.
2. **Draft call input** = goal + Stated profile + diagnostic summary + validated brief. The draft call's job is to group concepts into **Milestones** (each lists its Concept tags) and to put near-term steps under the first milestones only (ADR 0018 amendment per #195).
3. **Milestone edges are derived, not authored.** Milestone B requires milestone A if any concept in B requires a concept in A. Moko computes this and rejects a grouping that creates a cycle. So the model's freedom is in grouping, and the evidence for order stays on concept edges.
4. **Source links (the reopened question on #195):** 💭 attach sources to **milestones** (the union of their concepts' source ids, official docs first), not to steps. Steps stay launch points for chat or practice. Edges marked `'model'` show no source, which keeps them honest without a lecture.
5. **Persist the brief** with the Project (with `checkedAt`). Later Path revisions and the teaching prompt can then reuse it without searching again. Only the milestone list, never the brief, goes into each turn (open item "Teaching prompt" on #195).

---

## 5. Freshness and authority

- **Ranking** (💭 encoded in the research-pass prompt and in `kind`):
  1. Official docs and release notes on the project's own domain.
  2. Package registry and endoflife.date metadata.
  3. Current syllabi from universities or vendors, for ordering only.
  4. Everything else, never the sole basis for an edge.

  Anthropic's content-farm finding is the reason to say so explicitly ✅.

- **Version detection, in order:**
  1. The learner's own version: from the diagnostic ("which version are you on?") or, later, from the **Project folder** lockfiles (Repo mode is deferred on #195).
  2. Current stable from registries and endoflife.date (§2.4).
  3. Page dates (`page_age` on Anthropic results ✅; registry release dates).

  When the learner's version is older than current stable, the brief records both, and `cautions` names breaking changes from release notes. The path targets the learner's version unless they choose otherwise.

- **Recency of fetched pages:** Anthropic fetch may serve cached content; `use_cache: false` exists but adds latency ✅. OpenAI has a cache-only mode ✅. For drafting, cached is fine. Version facts come from registries, not search snippets.
- **Domain filters:** don't hard-allowlist per technology; that list can't be maintained. 💭 Use `blocked_domains` sparingly if a content farm keeps showing up, and rely on ranking.

---

## 6. Recommendation for Moko

1. **Two passes, behind one seam.** Add a `PathResearch` step before `draft_project`: `research(goal, profile, diagnostic) → PathBrief`, then today's draft call with the brief in its user message. The draft call keeps "Do not … use any other tool" (`projects.ts:33`).
2. **`SearchRoute` per selected account**, picked by code in the style of `grounding/policy.ts`:
   - **Hosted** for API-key `anthropic` (`web_search` + `web_fetch`, `max_uses` ≈ 5 and 3, `max_content_tokens` ≈ 8k, `allowed_callers: ["direct"]` unless dynamic filtering is proven through the adapter), API-key `openai` (Responses `web_search`, `max_tool_calls` ≈ 6, `search_context_size: "low"`), and `google` (Search grounding). Inject the tools with `onPayload`, or call the provider directly for this one pass. Keep the call to one request; don't try to resume `pause_turn`.
   - **Registry floor** for every account, including subscriptions and providers without search: Moko itself queries endoflife.date, PyPI, npm and crates.io for detected technologies, and fetches official docs pages whose URLs the model proposes. The model then writes the brief from those results (`grounding: 'registry-only'`).
   - **None** when offline: brief `grounding: 'none'`, draft from model knowledge.
3. **Budget:** cap search at about 5 searches and 3 fetches. 💭 That's about $0.05 in search fees on Anthropic/OpenAI plus the tokens of the results, once per Project creation and on an explicit "check sources again". Show nothing about cost unless the account is metered. Gemini's free 5,000/month covers normal use.
4. **Privacy copy:** hosted search sends no data to any new party, so a one-line note in the wizard is enough ("Moko asks <account> to search the web for this goal"). The registry floor sends only technology names. **Project source** excerpts and folder contents never go into the research pass unless the account is grounding-eligible and confirmed (`GLOSSARY.md:36-42`). Keep goal-derived search separate from source excerpts, as OpenAI advises for public vs private lookups ✅.
5. **Offline / no search:** never block Project creation (the path is a suggestion, `GLOSSARY.md:11-13`). Mark the path "Not checked against current sources" in plain words. When a search-capable route is available later, the tutor may offer a source check, delivered as an ordinary **Path revision** proposal the learner accepts or dismisses (ADR 0018).
6. **Don't** add a Moko-paid or BYO-key search API (Brave/Tavily/Exa) in v1. Revisit only if the registry floor proves too thin for non-coding goals.
7. **DAG:** concepts and `requires` edges live in the brief with sources or a `'model'` marker. Milestones group concepts. Milestone edges are derived and validated by Moko (§4). Sources attach to milestones, not steps.

---

## 7. Gaps and open questions

- Not verified: whether the ChatGPT-plan Codex backend or Kimi accepts a hosted search tool from Moko; xAI and Mistral search prices; Gemini grounding response shape; Groq/DeepSeek/Together search offerings.
- Not tested: injecting server tools through `onPayload` on a live account; whether pi-ai's Anthropic adapter tolerates `server_tool_use` blocks mid-stream (the code suggests they're ignored, §1.1).
- 💭 Cost figures in §6.3 are estimates from list prices, not measurements.
- Registry-only grounding helps coding goals (Coding is primary). For non-coding goals it adds little beyond official-docs fetches.

## Sources

**Repo:** `packages/agent/src/routes/projects.ts`; `packages/agent/src/session/turn.ts`; `packages/agent/src/provider/{registry,factories-subscription,factories-apikey}.ts`; `packages/agent/src/grounding/policy.ts`; `packages/agent/src/routes/{web-source,project-sources}.ts`; `packages/agent/GLOSSARY.md`; `docs/learning/GLOSSARY.md`; `docs/research/2026-11-12-pi-vs-opencode-sdk.md`; `docs/research/2026-11-15-desktop-provider-auth-assessment.md`; `docs/research/2026-11-30-learnharness-teaching-practice-learner-state.md`; `docs/research/2026-12-12-goal-first-curriculum-planning.md`; `@earendil-works/pi-ai@1.5.2` `dist/api/{anthropic-messages,openai-responses,openai-responses-shared,openai-codex-responses}.js`, `dist/types.d.ts`, `dist/providers/anthropic.js`.

**Web (✅ fetched 2026-12-16 unless marked):**

- Anthropic web search tool: https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool
- Anthropic web fetch tool: https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool
- OpenAI web search guide: https://developers.openai.com/api/docs/guides/tools-web-search
- OpenAI pricing (built-in tools): https://developers.openai.com/api/docs/pricing
- OpenAI deep research guide: https://developers.openai.com/api/docs/guides/deep-research
- Codex config (🔎 search snippet only): https://developers.openai.com/codex/config-basic
- Gemini API pricing: https://aistudio.google.com/docs/pricing
- OpenRouter web search: https://openrouter.ai/docs/guides/features/plugins/web-search
- xAI search tools: https://docs.grok.com/docs/guides/tools/search-tools
- Mistral web search connector: https://docs.mistral.ai/agents/tools/built-in/websearch
- Brave Search API pricing: https://api-dashboard.search.brave.com/documentation/pricing
- Tavily credits: https://docs.tavily.com/documentation/api-credits
- Anthropic, How we built our multi-agent research system: https://www.anthropic.com/engineering/multi-agent-research-system
- Anthropic, Effective context engineering for AI agents: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- endoflife.date API: https://endoflife.date/api/v1/products/apache-spark/ · PyPI JSON: https://pypi.org/pypi/pyspark/json · npm registry: https://registry.npmjs.org/react/latest
