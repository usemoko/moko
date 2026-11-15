# pi + vendored oh-my-pi provider authentication assessment for the desktop release

**Date:** 2026-11-15
**Ticket:** usemoko/moko#39 (child of map #38)
**Question:** What can the current pi (`@earendil-works/pi-ai` 1.5.2) plus vendored oh-my-pi auth baseline (`packages/agent-auth`) safely support in a distributed desktop learning app, and what gaps require a decision?

All claims are cited to primary sources (source files, license files, official provider docs/terms) fetched 2026-11-15. Policy claims that could not be verified from a primary source are marked **unresolved**. No credentials or env values were accessed.

---

## TL;DR

- **Provenance is clean.** The vendored pin (`can1357/oh-my-pi@84f5adc`, 2026-11-13) exists upstream; `LICENSE.oh-my-pi` matches upstream `LICENSE` verbatim (MIT); all seven skimmed source files are unchanged on current upstream `main` (533 commits ahead in 2 days, none touching the skimmed files). Attribution and skim scope in the package and ADR 0002 check out.
- **Runtime story holds.** Upstream oh-my-pi is now a Bun-first (`bun ≥ 1.4.4`, `bun:sqlite`) Rust-cored CLI distribution; the Node port in `packages/agent-auth` (`node:sqlite`) and the dependency on Node-library pi (`@earendil-works/pi-ai`, Node ≥ 22.19) remain the right shape for a desktop sidecar.
- **Feasibility is not the problem; permission is.** Technically the baseline can do multi-account OAuth + API-key auth for Anthropic, OpenAI (Codex), Kimi, GitHub Copilot and more. But three of the four vendored identity hooks sit on OAuth flows whose providers' published terms do **not** permit third-party-app use as implemented:
  - **Anthropic:** explicitly prohibited; third-party use bills per token from "extra usage," not the plan (Apr 2026 billing change; enforcement confirmed in pi's own tracker). pi-ai 1.5.2 additionally impersonates the Claude Code client (`user-agent: claude-cli/…`, "Stealth mode" tool naming).
  - **OpenAI:** a documented permission path now exists — "Sign in with ChatGPT" (SIWC) terms expressly allow apps to let users apply their ChatGPT plan — but it requires registering the app with its own identity; pi-ai instead reuses the Codex CLI's public OAuth client (`originator=pi`), which is tolerance, not permission.
  - **Kimi/Moonshot:** documented third-party path is console API keys against `api.kimi.com/coding`; OAuth is reserved for official clients and client-identifier tampering is an explicit suspendable violation. The vendored Kimi fingerprint wrapper (`X-Msh-*` headers, KimiCLI-compatible identity) is therefore the riskiest piece of the skim.
  - **GitHub Copilot:** no explicit prohibition found in published GitHub terms, but pi-ai impersonates the VS Code editor client and GitHub has suspended users over third-party tools (employee statements say the API is for officially supported clients). Enforcement risk, not written permission.
- **Safe subset for the release:** API-key auth for all providers (universally permitted, learner-owned, direct billing — matches the map's billing constraint), plus, on the OAuth side, only what a provider formally allows (today: OpenAI via a proper SIWC registration — a decision + registration task, not a code gap). Anthropic/Kimi/Copilot subscription OAuth as shipped in pi-ai should be treated as **not permitted for a distributed product**, whatever upstream tolerates for a hobby CLI.

---

## 1. Baseline inventory

| Piece | Version / pin | Source |
| --- | --- | --- |
| `packages/agent-auth` | vendored-and-skimmed from `github.com/can1357/oh-my-pi@84f5adc3bbfc0c2a7caecbad78b1b6eedf0a2939` | `packages/agent-auth/package.json` description; per-file provenance headers |
| `@earendil-works/pi-ai` | 1.5.2 (npm `latest`, published 2026-11-10; no newer dist-tag) | installed `package.json`; npm registry |
| `@earendil-works/pi-agent-core` | 1.5.2 | installed `package.json` |
| Upstream pi repo | `github.com/earendil-works/pi` (MIT, actively pushed 2026-11-15) | GitHub API |
| Repo engine | `node >= 26.13.0` (dev machine runs v24.21.0) | root `package.json` |

`packages/agent-auth` contents: credential-store contract, SQLite store (own v1 migration ladder), identity resolution (`email|org`), Anthropic/Codex/Kimi identity hooks, Kimi fingerprint fetch wrapper, trimmed refresh engine, replacement/org-scoped upgrade logic. Deferred: KDL flow engine, usage/ledger tables, pool/rank/rotation, broker/gateway — confirmed still absent from the package.

## 2. Upstream, license, and drift verification

### 2.1 What omp.sh is now

- `omp.sh` is **omp**, "a coding agent with the IDE wired in," built by **Stencil Labs** — a fork of Mario Zechner's **Pi**. Repository: [`github.com/can1357/oh-my-pi`](https://github.com/can1357/oh-my-pi) (39.1k stars, 39k commits, **MIT**). README: "Built by Stencil Labs · Fork of Pi by @mariozechner". (omp.sh; repo README, fetched 2026-11-15.)
- It is no longer a TypeScript-only fleet harness: prebuilt Rust core (~80k LoC), N-API addon, `bun.lock`/`bunfig.toml`, install requires `bun ≥ 1.4.4` (or a prebuilt binary). The npm packages are now `@oh-my-pi/*` (`@oh-my-pi/pi-ai`, `@oh-my-pi/pi-coding-agent`, …). (Repo README package tables.)
- The auth machinery the ADR references still lives at `packages/ai/src/auth/` (`sqlite-credential-store.ts` ~82KB, `refresh.ts` ~51KB, `store.ts`, `types.ts`, plus the deferred fleet modules `pool/rank/rotation/select/cascade/blocks/usage`). (GitHub contents API, `ref=main`.)

### 2.2 Vendored pin

- Commit `84f5adc3bbfc0c2a7caecbad78b1b6eedf0a2939` exists on `can1357/oh-my-pi` (commit date 2026-11-13, two days before this research — i.e. the pin is essentially current `main`). (GitHub commits API.)
- Upstream `LICENSE` at that pin is **MIT, "Copyright (c) 2025 Mario Zechner / 2025-2026 Can Bölük / 2026 Stencil Labs, Inc."** — byte-identical header to `packages/agent-auth/LICENSE.oh-my-pi`. Attribution is accurate and sufficient for MIT (retained copyright + permission notice). (Raw file fetch at pin vs local file.)
- **Drift check:** `main` is 533 commits ahead of the pin (300 files changed in ~2 days — upstream velocity is extreme). None of the seven skimmed source files changed:
  - `packages/ai/src/auth/sqlite-credential-store.ts` — clean
  - `packages/ai/src/auth/store.ts` — clean
  - `packages/ai/src/auth/refresh.ts` — clean
  - `packages/ai/src/auth/types.ts` — clean
  - `packages/ai/src/registry/oauth/kimi.ts` — clean
  - `packages/ai/src/registry/oauth/anthropic.ts` — clean
  - `packages/ai/src/registry/oauth/openai-codex.ts` — clean
  Changed auth-adjacent files are all in the deliberately-deferred set (`blocks.ts`, `pool.ts`) or new providers not vendored (`antigravity-cli`, `perplexity`, `xiaomi`, new KDL rules). (GitHub compare API.)
- Consequence: the ADR's "hard to reverse / cherry-pick by hand" consequence is real but currently cheap to act on — a re-skim today would be a no-op. At upstream's velocity this will not stay true for long.

### 2.3 Package-boundary reassessment (vs ADR's rejected option)

- The ADR rejected an npm dependency on `@oh-my-pi/*` because the auth code was "not packaged separately from the fleet machinery" and the toolchain was Bun-first. This remains accurate: `packages/ai` on npm ships as `@oh-my-pi/pi-ai` inside the Bun workspace, still entangled with the pool/rank/rotation fleet modules, and the repo builds through Bun + Bazel + Rust. Vendoring the skim remains justified. (Repo README dev setup; package tables.)

## 3. Runtime constraints

- Upstream oh-my-pi: Bun-first toolchain (`bun setup`, `bun dev`, `bun ≥ 1.4.4`), Rust/N-API core, `bun:sqlite` in the auth store. Embedding it in a Node desktop sidecar would drag Bun into the toolkit — the ADR's driver-port decision stands. (Repo README; ADR 0002.)
- `@earendil-works/pi-ai` 1.5.2: `"engines": {"node": ">=22.19.0"}`, MIT, `type: module`, ships compiled `dist/` — a plain npm dependency for Node hosts. Root repo engine (`>=26.13.0`) exceeds this; `node:sqlite`'s `DatabaseSync` (used by the ported store) is available in-repo. No Bun anywhere in the dependency path. (Installed `package.json`; root `package.json`; `sqlite-credential-store.ts` import.)
- pi-ai's OAuth callback server uses `http.createServer` and is "only intended for CLI use, not browser environments" (`auth/oauth/anthropic.js` header) — fine for a localhost desktop sidecar, but the OAuth flows assume a loopback browser redirect (Kimi uses RFC 8628 device flow, which needs no browser redirect — the best fit for desktop).

## 4. Provider flows in pi-ai 1.5.2 (technical feasibility)

Verified from the installed `dist/` of `@earendil-works/pi-ai@1.5.2`:

| Provider | Flow | Endpoints / client identity | Refresh |
| --- | --- | --- | --- |
| Anthropic (Claude Pro/Max) | OAuth authorization-code + PKCE, loopback callback (port 53692, fallback free port; copy-code fallback) | `https://claude.ai/oauth/authorize`, token `https://platform.claude.com/v1/oauth/token`; hardcoded client ID (base64 `OWQxYzI1MGEt…` = the Claude Code client); scopes `org:create_api_key user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload` | `refresh_token` grant at platform.claude.com; new refresh token rotated in |
| OpenAI Codex (ChatGPT plan) | OAuth authorization-code + PKCE | issuer `https://auth.openai.com`; **client ID `app_EMoamEEZ73f0CkXaXp7hrann`** (the Codex CLI's public client); `originator=pi` on the authorize URL; inference via `chatgpt.com/backend-api/codex/responses` | `refresh_token` grant; **refresh tokens are single-use rotating** |
| Kimi Code (subscription) | RFC 8628 device flow (15-min timeout, 5s poll) | `https://auth.kimi.com/api/oauth/device_authorization` + `/api/oauth/token`; client ID `17e5f671-d194-4dfb-9706-5516cb48c098` (the first-party kimi-code-cli client); inference `https://api.kimi.com/coding` as Bearer | token grant with `refresh_token`; max 3 retries |
| GitHub Copilot | GitHub OAuth device flow → Copilot token | `github.com/login/device/code`, `/oauth/access_token`, `api.github.com/copilot_internal/v2/token`; requests sent with **`User-Agent: GitHubCopilotChat/0.35.0`, `Editor-Version: vscode/1.107.0`, `Copilot-Integration-Id: vscode-chat`** | Copilot token has own expiry; re-fetch via GitHub token |
| API-key providers (Anthropic platform, OpenAI platform, OpenRouter, Google, Vertex, Bedrock, …) | static key | provider env/config | n/a |

Notes confirmed against ADR claims:

- pi-ai's `CredentialStore` remains one-credential-per-provider (`InMemoryCredentialStore` is the only shipped implementation; `credential-store.d.ts`: "Keyed by `Provider.id`, one credential per provider"). The multi-account store must stay ours. ✔
- pi-ai's Kimi flow sends **no** fingerprint/`X-Msh-*` headers and its provider-level `headers` field is not merged onto requests in 1.5.2 (no header handling in `providers/kimi-coding.js`). The vendored fetch wrapper that injects `X-Msh-*` headers (touching only `auth.kimi.com`/`api.kimi.com`) is still required for the subscription endpoint to accept the client. ✔ (This also means the wrapper is precisely the piece that impersonates the first-party Kimi client.)
- pi-ai's Anthropic **API layer** (`api/anthropic-messages.js`) sends `user-agent: claude-cli/${claudeCodeVersion}` and contains the comment `// Stealth mode: Mimic Claude Code's tool naming exactly`. The impersonation is not only in the OAuth handshake; it is on every inference request.

## 5. Account identity, refresh, revocation behavior

From the vendored package (skimmed, matches upstream at pin) + pi-ai:

- **Identity:** account key = `email|org` where the provider exposes them; decoded from access-token JWTs for Codex (`chatgpt.com` workspace as org) and Kimi (`user_id|sub`); Anthropic identity bootstrapped after first exchange; API keys keyed by non-secret fingerprint. Opaque tokens stay identity-less; a fresh device login supersedes identity-less rows (no duplicates). One-way org-scoped upgrade (`replacement-org-scoped.ts`). ✔ matches ADR.
- **Refresh:** single-flight per row, 60s skew, merge-don't-replace (rotated refresh tokens merged into the stored row), definitive-failure soft-delete. pi-ai's own per-provider refresh functions match (Anthropic 5-min early-expiry margin; Codex rotating single-use refresh — the merge-don't-replace semantics matter here, since naïve replace loses tokens on concurrent refresh).
- **Revocation:** no OAuth `revoke` call exists anywhere in pi-ai 1.5.2 (`grep` over `dist/auth/**`). Logout = delete the local credential row; the grant itself is revoked by the user in the provider's account settings (all four providers expose a sessions/apps settings page). Revocation in a desktop app therefore reduces to soft-delete + "manage at provider" deep-link. This is a UX/design fact worth recording, not a gap.

## 6. Permission research: documented third-party eligibility, billing, ToS

This is the decisive section for a **distributed** desktop product. Upstream pi is a hobby CLI whose maintainer explicitly accepts the risk ("it still works, but you are at risk of getting your account banned"); that risk posture does not transfer to a shipped product.

### 6.1 Anthropic — **prohibited as implemented**

- Claude Code legal page ([code.claude.com/docs/en/legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance)): "OAuth authentication is intended exclusively for purchasers of Claude Free, Pro, Max, Ultra, Team, and Enterprise subscription plans and is designed to support ordinary use of Claude Code and other native Anthropic applications." **"Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens."** "Anthropic reserves the right to take measures to enforce these restrictions and may do so without prior notice."
- Billing reality: since the April 2026 change, recognized third-party use draws from **extra usage billed per token at API rates**, not plan limits; Anthropic's April 2026 email: "To keep using third-party harnesses with your Claude plan, enable extra usage." (Documented in [JetBrains/thinkrail#437](https://github.com/JetBrains/thinkrail/issues/437) with pi's tracker citations; The Register, 2026-02-20.)
- A formally open feature request for an official third-party path exists ([anthropics/claude-code#82266](https://github.com/anthropics/claude-code/issues/82266), open as of 2026-09-16).
- The compliant paths today: **API keys** (Claude Console), or **running the unmodified official Claude Code binary** under the user's own subscription ([Zed, 2026-05-14 + update 2026-06-16](https://zed.dev/blog/anthropic-subscription-changes); the announced "Agent SDK credit" split for third-party/ACP usage was deferred but not cancelled).
- Verdict for Moko: the pi-ai Anthropic OAuth flow — and the vendored Anthropic identity hook riding on it — is **not permitted** for the desktop release. The hook itself is harmless code, but wiring it to pi-ai's flow ships a ToS violation plus client impersonation.

### 6.2 OpenAI — **permission path exists; pi-ai doesn't use it**

- OpenAI now ships a formal program: **Sign in with ChatGPT (SIWC)** ([openai.com/policies/sign-in-with-chatgpt-terms/](https://openai.com/policies/sign-in-with-chatgpt-terms/)). The terms expressly allow an app to "enable users to apply their ChatGPT plans in your app," with sharp conditions:
  - Requests must originate from the **user's local runtime** (or a remote runtime only that user controls) — a desktop sidecar qualifies;
  - **Connected application only** — no general-purpose API access for other tools;
  - **No charge** — "Users must be able to use their ChatGPT plan through SIWC without paying you or upgrading to a paid version of your application" (compatible with the map's no-Moko-billing constraint);
  - Token storage must be **local and under the user's control** — the plaintext 0600 SQLite store arguably satisfies the letter, though the OS keychain is the stronger reading;
  - **"Use your app's own name during sign-in… Do not impersonate OpenAI, another application or entity, or another open-source project."**
- User-facing confirmation that ChatGPT plans work in "participating commercial apps and sites" (Go/Plus/Pro/Business): [OpenAI help 20001542](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites), updated 2026-11-12.
- pi-ai 1.5.2 does **not** use SIWC: it reuses the Codex CLI's public OAuth client (`app_EMoamEEZ73f0CkXaXp7hrann`) with `originator=pi`. OpenAI has not published a prohibition equivalent to Anthropic's (public signal from Codex engineering has been tolerant of third-party harnesses), but tolerance is not permission, and the SIWC terms' no-impersonation clause cuts against borrowing the Codex client identity for a distributed app. **Unresolved:** whether a third-party app may use the Codex OAuth public client directly without SIWC registration. The clean path is registering Moko as a SIWC app with its own identity.
- Verdict for Moko: technically feasible today; permission available through a registration step (product/legal decision, not a code gap). Refresh-token rotation semantics (single-use, persist atomically) are already handled correctly by the vendored merge-don't-replace engine.

### 6.3 Kimi / Moonshot — **OAuth not sanctioned; API-key path documented**

- Kimi's membership guide ([kimi.com/en/help/kimi-code/membership-guide](https://www.kimi.com/en/help/kimi-code/membership-guide)) documents the third-party path: create an **API Key** in the Kimi Code console and configure tools with Base URL `https://api.kimi.com/coding/v1` (OpenAI-compatible) or `https://api.kimi.com/coding/` (Anthropic-compatible). It explicitly warns: **"Please maintain the tool's real identity identifier… Tampering with the client identifier (User-Agent) is considered a violation and may result in suspension of membership benefits."**
- The OAuth device flow (and the `X-Msh-Platform`/fingerprint headers the vendored wrapper injects) is the first-party kimi-code-cli identity; Kimi directs third-party tools to API keys, and the `api.kimi.com/coding` server enforces a client-identity allowlist ([MoonshotAI/kimi-code#1795](https://github.com/MoonshotAI/kimi-code/issues/1795), [#3051](https://github.com/MoonshotAI/kimi-code/issues/3051) — third-party agents requesting their own whitelist entries rather than spoofing). Community ToS analysis of the Kimi user agreement flags its broad "no automated means" clause as additionally restrictive ([jsclaw/jsclaw#85](https://github.com/jsclaw/jsclaw/issues/85), 2026-06-12).
- Practical confirmation that the sanctioned path works: Kimi Code API keys (`sk-kimi-…`, up to 5 per account) authenticate Anthropic-compatible requests to `api.kimi.com/coding/v1` (jsclaw smoke test above; Kimi docs).
- Verdict for Moko: **Kimi subscription OAuth (device flow + fingerprint wrapper) should be treated as not permitted** for release. The Kimi Code **API key** path is documented and permitted and would ride pi-ai's Kimi provider with a static key. The vendored `kimi-fingerprint.ts` wrapper is the highest-risk file in the package under this reading.

### 6.4 GitHub Copilot — **no written prohibition found; real enforcement risk**

- Third-party legal review of GitHub's published terms (Copilot Product Specific Terms — deprecated 2026-03-05 in favor of the [GitHub Generative AI Services Terms](https://github.com/customer-terms), Acceptable Use Policies, ToS) found **no clause prohibiting third-party clients using a paid Copilot credential** (community review, 2026-04-04; itself a secondary source — **unresolved** as a primary legal fact).
- Counter-signals: a GitHub employee stated the API is "intended solely for officially supported clients" (not in any legal document), and users report suspensions for third-party tool use ([r/GithubCopilot](https://www.reddit.com/r/GithubCopilot/comments/1rgxy5v/), 2026-02-28). pi-ai's Copilot flow impersonates the VS Code editor (`Copilot-Integration-Id: vscode-chat`), which is client-identity misrepresentation even if the terms are silent.
- Verdict for Moko: **permission unresolved, risk nonzero.** If Copilot is in scope, the honest path is GitHub's official extension/agent surface (Copilot SDK) rather than the `copilot_internal` token dance; at minimum, do not ship the VS Code impersonation.

### 6.5 Feasibility vs permission matrix

| Provider path | Technically works (pi-ai 1.5.2 + agent-auth) | Documented third-party permission | Billing for user | Release-safe? |
| --- | --- | --- | --- | --- |
| Anthropic API key | yes | yes (Console ToS) | pay-as-you-go API | **yes** |
| OpenAI API key | yes | yes | pay-as-you-go API | **yes** |
| OpenRouter / Google / Vertex / Bedrock / etc. API key | yes | yes | pay-as-you-go API | **yes** |
| OpenAI ChatGPT plan via SIWC (own registration) | yes (small identity swap) | **yes, formal program** (SIWC terms) | plan + credits | **yes, after registration decision** |
| OpenAI ChatGPT plan via pi-ai's Codex client | yes | no — tolerance only (**unresolved**) | plan; risk of revocation | no (as shipped) |
| Anthropic Pro/Max OAuth (pi-ai flow) | yes | **explicitly prohibited** | extra usage, per-token | **no** |
| Kimi Code subscription OAuth (device flow + fingerprint wrapper) | yes | not sanctioned; anti-tamper clause | membership | **no** |
| Kimi Code API key (`api.kimi.com/coding`) | yes | **yes (documented)** | membership + rate limits | **yes** |
| GitHub Copilot (pi-ai internal flow) | yes | not written; enforcement risk | subscription | unresolved — needs decision |
| Local models (Ollama/LM Studio/llama.cpp via pi-ai) | yes | n/a | none | **yes** |

## 7. Gaps requiring a decision (not research)

1. **Provider allowlist for the release.** The permission matrix yields a clear safe set (API keys everywhere; SIWC for ChatGPT plan if registered; Kimi Code API key; local models) and a clear unsafe set (Anthropic OAuth, Kimi OAuth, Copilot internal flow). Which providers ship in v1 is a product decision.
2. **SIWC registration.** Enables the "use your existing ChatGPT plan" story through a documented permission path. Requires registering Moko as an app with its own identity and conforming to SIWC terms (local runtime, connected-app-only, no charge for plan use). Owner: human/legal.
3. **Anthropic subscription story.** There is no compliant in-app OAuth path; the only compliant subscription routes are "user brings an API key" or "user runs the official Claude Code binary" (heavy for a consumer learning app). Whether to offer Anthropic at all beyond API keys is a product decision.
4. **Kimi fingerprint wrapper disposition.** `kimi-fingerprint.ts` exists solely to make the unsanctioned OAuth path work. If Kimi ships via API key, the wrapper and `kimi-identity.ts` become dead weight carrying legal risk — a keep/retire decision tied to #1.
5. **Copilot in or out.** Needs a real legal read of the Generative AI Services Terms, or use of GitHub's official SDK surface; do not ship the VS Code impersonation.
6. **Credential storage posture.** SIWC terms want tokens "local and under the user's control"; the current plaintext 0600 SQLite store matches the current ADR's "plaintext now, keychain later." The keychain migration moves from nice-to-have to terms-relevant if SIWC ships. (varlock-style handling stays as-is; no secrets in issues/artifacts.)
7. **Provider-policy monitoring.** Three of the four permission boundaries changed within the last 12 months (Anthropic Feb/Apr/Jun 2026, OpenAI SIWC launch, Kimi whitelist enforcement). The release needs an owner for re-verifying this matrix before ship.

## 8. Adoption options (no choice made)

- **A. API-key-first release.** Ship provider switching over API keys (Anthropic/OpenAI/Kimi Code keys/OpenRouter/local), keep the multi-account store, defer all subscription OAuth. Zero permission risk, matches the map's learner-owned/direct-billing constraint, smallest delta from the current baseline.
- **B. A + registered SIWC.** Add ChatGPT-plan sign-in through a Moko-registered SIWC app, using pi-ai's flow shape with Moko's own client identity. Adds the consumer-subscription onboarding story through a documented path, at the cost of a registration/legal step and SIWC conformance review.
- **C. Status quo upstream-parity.** Ship pi-ai's OAuth flows as-is (Anthropic, Codex, Kimi). Technically the least work and what upstream does; permission-hostile as shown above. Not recommended for a distributed product, recorded for completeness.

## 9. Sources (all fetched/verified 2026-11-15)

- `packages/agent-auth` source + headers; `packages/agent/docs/adr/0002-vendored-multi-account-auth.md`; installed `@earendil-works/pi-ai@1.5.2` dist (`auth/oauth/anthropic.js`, `auth/oauth/openai-codex.js`, `auth/oauth/kimi-coding.js`, `auth/oauth/github-copilot.js`, `api/anthropic-messages.js`, `providers/kimi-coding.js`, `auth/credential-store.d.ts`).
- GitHub API: `can1357/oh-my-pi` repo, commit `84f5adc`, `compare/84f5adc...main` (533 ahead, skimmed files clean), `LICENSE` at pin; `earendil-works/pi` (MIT); npm registry `@earendil-works/pi-ai` (1.5.2 latest, MIT, Node ≥ 22.19).
- omp.sh site and repo README (Stencil Labs, MIT, Bun/Rust distribution, `@oh-my-pi/*` packages).
- Anthropic: [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance); The Register 2026-02-20; [anthropics/claude-code#82266](https://github.com/anthropics/claude-code/issues/82266); [Zed blog 2026-05-14](https://zed.dev/blog/anthropic-subscription-changes) (update 2026-06-16: Agent SDK credit change deferred); [JetBrains/thinkrail#437](https://github.com/JetBrains/thinkrail/issues/437) (pi tracker history + extra-usage billing behavior).
- OpenAI: [Sign in with ChatGPT Terms](https://openai.com/policies/sign-in-with-chatgpt-terms/); [help 20001542](https://help.openai.com/en/articles/20001542) (2026-11-12); [help 11369540](https://help.openai.com/en/articles/11369540); [openai/codex#8338](https://github.com/openai/codex/discussions/8338); [Zylos research 2026-07-13](https://zylos.ai/research/2026-07-13-subscription-auth-boundaries-official-cli-agent-automation/) (secondary synthesis of primary terms).
- Kimi/Moonshot: [Kimi Code membership guide](https://www.kimi.com/en/help/kimi-code/membership-guide); [MoonshotAI/kimi-code#1795](https://github.com/MoonshotAI/kimi-code/issues/1795), [#3051](https://github.com/MoonshotAI/kimi-code/issues/3051); [jsclaw/jsclaw#85](https://github.com/jsclaw/jsclaw/issues/85) (ToS clause quotes + API-key verification); `MoonshotAI/kimi-cli` device-flow source.
- GitHub Copilot: [GitHub Generative AI Services Terms](https://github.com/customer-terms); [Copilot Product Specific Terms (deprecated 2026-03-05)](https://github.com/customer-terms/github-copilot-product-specific-terms); [r/GithubCopilot thread 2026-02-28](https://www.reddit.com/r/GithubCopilot/comments/1rgxy5v/) (suspension report; secondary).

**Secondary/unverified, marked unresolved inline:** GitHub's internal "officially supported clients only" position (employee statement, no legal text); whether OpenAI tolerates Codex-client reuse by distributed apps long-term; Kimi user-agreement "automated means" clause's reach beyond the consumer web product (quoted via jsclaw's issue, not read in the original document).
