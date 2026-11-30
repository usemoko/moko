# Anthropic third-party OAuth policy — re-verification

**Date:** 2026-11-30
**Question:** Do Anthropic's current official terms/docs permit a third-party desktop app (Moko, oh-my-pi) to let users authenticate with their own Claude subscription via the Claude Code OAuth flow and send inference requests?
**Context:** Disputes the prohibition claimed in [2026-11-15-desktop-provider-auth-assessment.md](2026-11-15-desktop-provider-auth-assessment.md) §6.1, citing oh-my-pi/omp.sh support and months of working use. All claims below re-fetched from primary sources on 2026-11-30. _[quote]_ = verbatim; _[interpretation]_ = reading of primary sources; _unverified_ = not confirmable from a primary source. No credentials or provider calls used.

---

## TL;DR

- **Verdict: prohibited — the 2026-11-15 assessment's permission conclusion stands, unchanged in substance.** Anthropic's legal page still says, verbatim: _[quote]_ "Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens — sign-in to a Claude account must complete through Anthropic's own flow." ([legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance), fetched 2026-11-30.)
- **The Agent SDK docs close the "but what about an official SDK" loophole explicitly:** _[quote]_ "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK. Use the API key authentication methods described in the Quickstart instead." ([Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview), fetched 2026-11-30.) So even building on Anthropic's own Agent SDK does not confer OAuth permission without prior approval.
- **oh-my-pi's support is technical only.** omp's README lists `Anthropic oauth` ("signs in with your provider account") among 60+ providers, with no statement of Anthropic authorization anywhere in the README or docs (repo code search for permission/terms language returns nothing). Months of working use is non-enforcement against an individual user of an OSS CLI, not provider permission. The legal page adds: _[quote]_ "Anthropic reserves the right to take measures to enforce these restrictions and may do so without prior notice."
- **One correction in the user's favor — billing, not permission.** The 2026-11-15 report said third-party use bills per-token from "extra usage" (April 2026 change). Anthropic's current help center says that split was **paused**: _[quote]_ "We've paused the previously-announced changes to Claude Agent SDK usage. For now, nothing has changed: Claude Agent SDK, `claude -p`, and third-party app usage still draw from your subscription limits." ([Agent SDK plan article](https://support.claude.com/en/articles/15036540), updated 2026-10-30, fetched 2026-11-30.) This describes billing for _recognized_ third-party surfaces; it does not legitimize an unapproved OAuth client, whose treatment remains at Anthropic's enforcement discretion.
- **What Moko may safely use for the live test:** a learner-owned **API key** (Console, pay-as-you-go), or driving the **unmodified official Claude Code binary** under the user's own subscription (per the legal page's platform-hosting conditions). Not its own OAuth client against the Claude Code client ID.

---

## 1. Current permission language (primary, fetched 2026-11-30)

### 1.1 Legal and compliance page

[code.claude.com/docs/en/legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance):

- _[quote]_ "OAuth authentication is intended exclusively for purchasers of Claude Free, Pro, Max, Ultra, Team, and Enterprise subscription plans and is designed to support ordinary use of Claude Code and other native Anthropic applications."
- _[quote]_ "Developers building products or services that interact with Claude's capabilities, including those using the Agent SDK, should use API key authentication through Claude Console or a supported cloud provider. Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens — sign-in to a Claude account must complete through Anthropic's own flow."
- _[quote]_ "Anthropic reserves the right to take measures to enforce these restrictions and may do so without prior notice."
- The same page now carries an explicit **hosting carve-out** ("Can customers offer Claude Code in their products?"): a customer may preinstall/run Claude Code in its product if (a) _[quote]_ "The Claude Code binary must not be modified," and (b) _[quote]_ "Each end user must authenticate with their own Anthropic API key, Claude subscription plan credentials, or 3P inference provider credential… That usage is billed directly to the end user." And: _[quote]_ "Nor does it prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription, including where a platform hosts Claude Code." This is the only subscription-OAuth-shaped path the page blesses, and it is about running **Anthropic's binary**, not implementing Anthropic's OAuth flow in your own client. _[interpretation]_

Delta vs. 2026-11-15: the prohibition sentences are materially identical (Ultra added to the plan list; "sign-in… must complete through Anthropic's own flow" now explicit). The hosting carve-out section is the notable addition/emphasis. _[interpretation, from side-by-side read of the two fetches]_

### 1.2 Agent SDK overview

[code.claude.com/docs/en/agent-sdk/overview](https://code.claude.com/docs/en/agent-sdk/overview):

- _[quote]_ "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK. Use the API key authentication methods described in the Quickstart instead."

_[interpretation]_ This forecloses the argument that routing through Anthropic's own SDK makes subscription OAuth permissible: Anthropic contemplates an **approval** mechanism ("unless previously approved" — e.g., Zed's arrangement, per [zed.dev/blog/anthropic-subscription-changes](https://zed.dev/blog/anthropic-subscription-changes), secondary) but grants nothing by default. The open feature request for a general third-party auth path, [anthropics/claude-code#82266](https://github.com/anthropics/claude-code/issues/82266), remains **open** (created 2026-07-29, last updated 2026-11-20, 2 comments, labels `enhancement`, `area:auth` — GitHub API, fetched 2026-11-30), confirming no general path has been opened.

### 1.3 What is permitted today (primary)

| Path                                                                                                          | Source                                                                                                                                                                               | Basis                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API key from Claude Console (pay-as-you-go)                                                                   | [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance); [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)                               | _[quote]_ "should use API key authentication through Claude Console or a supported cloud provider"                                                                                                                                                                                  |
| Unmodified Claude Code binary, end user's own subscription, billed to end user                                | [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance) hosting carve-out                                                                                       | quotes in §1.1; requires agreeing to Commercial Terms                                                                                                                                                                                                                               |
| Linked billing (beta): app requests billed to the user's Console org, app never sees an API key               | [support 18467148](https://support.claude.com/en/articles/18467148)                                                                                                                  | _[quote]_ "The app never receives your API key or your Claude password. Anthropic bills your organization directly." Note: _[quote]_ "Claude subscription plans (Pro, Max, Ultra, Team, and Enterprise) can't be linked" — this is a Console-billing feature, not a plan-OAuth path |
| Monthly API credits bundled with Max/Ultra/Team, for Agent SDK / `claude -p` via a linked Console org API key | [support 17154008](https://support.claude.com/en/articles/17154008) via [support 15036540](https://support.claude.com/en/articles/15036540) (Oct 7, 2026 update)                     | _[quote]_ "They cover the Claude API, Claude Managed Agents, and the Claude Agent SDK and `claude -p` when you run them with an API key from your linked Claude Console organization."                                                                                              |
| Previously-approved third-party integrations (e.g., Zed)                                                      | [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) ("unless previously approved"); [Zed blog](https://zed.dev/blog/anthropic-subscription-changes) (secondary) | approval is per-app, via Anthropic; not self-serve                                                                                                                                                                                                                                  |

## 2. Billing reality — correction to the 2026-11-15 report

- The 2026-11-15 report stated third-party use "draws from extra usage billed per token at API rates, not plan limits" (April 2026 change, cited via secondary aggregations).
- Current official billing guidance: _[quote]_ "**Update June 15, 2026:** We've paused the previously-announced changes to Claude Agent SDK usage. For now, nothing has changed: Claude Agent SDK, `claude -p`, and third-party app usage still draw from your subscription limits." ([support 15036540](https://support.claude.com/en/articles/15036540), page updated 2026-10-30.) The October 7, 2026 update adds that Max/Ultra/Team monthly API credits cover Agent SDK / `claude -p` **only when run with a Console API key**; _[quote]_ "when you're signed in with your Claude plan, the Claude Agent SDK and `claude -p` still draw from your subscription limits."
- _[interpretation]_ Consequences:
  1. For **recognized** third-party surfaces (approved integrations, Agent SDK with plan sign-in), usage currently bills against **plan limits**, not per-token extra usage. The per-token split exists as an announced-but-paused change and may return.
  2. [Buy usage bundles](https://support.claude.com/en/articles/14246112) (updated ~2026-11) confirms the plan-side pool: _[quote]_ "Your usage bundle balance is a single pool that applies across Claude, Claude Desktop, Claude Mobile (iOS and Android), Claude Code, Cowork, and third-party products that use your Claude account." — again describing the _recognized_ category.
  3. For an **unapproved** client like omp/pi-ai's OAuth flow, there is no official billing commitment at all; the legal page reserves enforcement "without prior notice." Community reports of extra-usage billing / HTTP 400s for such harnesses (e.g., [codenote.net 2026-09-01](https://codenote.net/en/posts/hermes-agent-claude-third-party-extra-usage-http-400), secondary) describe enforcement behavior, not a published billing rule. _unverified as policy_

## 3. oh-my-pi / omp.sh — technical support, not authorization

- omp's README ([can1357/oh-my-pi](https://github.com/can1357/oh-my-pi), fetched 2026-11-30; repo MIT, pushed 2026-11-30, 40.2k stars) lists under "Frontier APIs": _[quote]_ "Anthropic `oauth`", with the legend _[quote]_ "`oauth` signs in with your provider account". That is a capability statement.
- No permission claim exists upstream: GitHub code search over the repo for "extra usage" and for Anthropic-terms language returns nothing; the README and docs contain no statement that Anthropic authorizes this use. _[interpretation of absence; search-based, not exhaustive of every doc file]_
- The technical implementation remains what the 2026-11-15 report documented in pi-ai 1.5.2: the OAuth handshake uses the Claude Code client ID and inference requests send `user-agent: claude-cli/…` with "Stealth mode" tool naming. _[quote from installed dist, cited in the 11-15 report §4]_ An app that reuses this flow is (a) offering Claude.ai login in its own application, (b) storing/intermediating the resulting tokens, and (c) misrepresenting its client identity — all three squarely inside the quoted prohibitions. _[interpretation]_
- Months of individual use without a ban is consistent with Anthropic tolerating small-scale OSS CLI usage while prohibiting it in terms; tolerance is not permission, and a distributed desktop product changes the exposure. _[interpretation]_

## 4. Answers

**Permitted / prohibited / unresolved?**

- **Prohibited (current primary sources):** a third-party app implementing its own Claude Code OAuth flow — offering Claude.ai login, routing inference through plan credentials, or storing/intermediating the tokens — without prior approval from Anthropic. This covers Moko or oh-my-pi shipping pi-ai's Anthropic OAuth flow as-is. Sources: §1.1, §1.2.
- **Permitted:** learner-owned Console API keys; linked billing (beta, Console-billed, not plan-billed); the unmodified official Claude Code binary under the user's own subscription (hosting conditions + Commercial Terms); previously-approved integrations; Agent SDK / `claude -p` with a Console API key (optionally drawing Max/Ultra/Team monthly API credits).
- **Unresolved:** (a) whether Anthropic's approval path ("unless previously approved") is open to an app like Moko and on what terms — no public self-serve process found; would require contacting Anthropic ([contact sales link is given on the legal page itself](https://www.anthropic.com/contact-sales)); (b) whether the paused extra-usage split returns, and when; (c) exact enforcement treatment of unapproved OAuth clients (billing, rate limits, account action) — deliberately discretionary per the legal page.

**Extra-usage billing implications:** the per-token extra-usage billing for third-party/Agent-SDK usage announced in spring 2026 is **paused** as of 2026-11-30; recognized third-party usage currently draws from plan limits. For unapproved clients there is no billing guarantee in either direction. _[interpretation of §2 sources]_

**What Moko may safely use for the live test (no credentials touched by this research):**

1. **API-key path** — user supplies their own Console key; Moko never sees plan OAuth. Lowest risk, matches the 2026-11-15 report's Option A.
2. **Official-binary path** — if a subscription onboarding story is needed, drive the unmodified `claude` binary with the user's own login, per the hosting carve-out (note the Commercial Terms agreement requirement).
3. **Not the OAuth flow** — do not wire the vendored Anthropic identity hook to pi-ai's Claude Code OAuth client for the test; that is the prohibited configuration, regardless of omp.sh supporting it technically.

## 5. Sources (all fetched 2026-11-30)

Primary:

- [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) — OAuth exclusivity, third-party prohibition, credential-intermediation ban, hosting carve-out, enforcement reservation.
- [Claude Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) — "Unless previously approved…" note.
- [Claude Code authentication docs](https://code.claude.com/docs/en/authentication) — credential types and precedence (context only; no third-party permission language).
- [Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540) — June 15, 2026 pause; Oct 7, 2026 monthly-API-credit update.
- [Use your Claude Platform account in a third-party app (linked billing)](https://support.claude.com/en/articles/18467148) — beta linked billing; subscription plans can't be linked.
- [Buy usage bundles](https://support.claude.com/en/articles/14246112) — bundle balance spans "third-party products that use your Claude account."
- [Use Claude Code with your Pro, Max, or Ultra plan](https://support.claude.com/en/articles/11145838) — plan limits, API-credit opt-in behavior (context).
- [anthropics/claude-code#82266](https://github.com/anthropics/claude-code/issues/82266) — third-party subscription-auth feature request, still open (GitHub API).
- [can1357/oh-my-pi README](https://github.com/can1357/oh-my-pi) + [omp.sh](https://omp.sh) — `Anthropic oauth` capability listing; no authorization claim (GitHub API + raw README).

Secondary (marked where relied on):

- [Zed: Anthropic subscription changes](https://zed.dev/blog/anthropic-subscription-changes) — example of a previously-approved integration.
- [codenote.net on Hermes/Claude extra-usage 400s](https://codenote.net/en/posts/hermes-agent-claude-third-party-extra-usage-http-400) — enforcement anecdote for unapproved harnesses.
