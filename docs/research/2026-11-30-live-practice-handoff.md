# Live practice handoff verification

**Date:** 2026-11-30
**Ticket:** [Verify practice handoff on live provider accounts](https://github.com/usemoko/moko/issues/63)
**Scope:** Opted-in live provider requests through Moko's existing local sidecar, using a synthetic stale-read workspace learning record. No credentials or account identifiers are included.

## Verdict

All three initial switch paths produced nine successful, captured turns and support a **narrow continuity claim at the seeded-text/sidecar seam**:

- the next requested turn's terminal attribution exactly matched the selected provider, public account key, and model;
- the selected model continued the same unfinished problem from the supplied record;
- clarification stayed distinct from solution help;
- hints did not disclose the full answer or prepared solution before submission;
- feedback addressed the learner's diagnosis, proposed mitigation, and the substance of the earlier hint.

This is **not** evidence that Moko already persists or enforces that state in Focus. Focus, local learning-record persistence, and app-enforced practice/solution gates remain unimplemented and unobserved.

## Method

Account labels are local pseudonyms: **A1** and **A2** are distinct user-confirmed Kimi accounts; **B1** is the opted-in Anthropic account.

| Path                         | Synthetic source          | Live target                       | Target account type |
| ---------------------------- | ------------------------- | --------------------------------- | ------------------- |
| Same-provider model switch   | Kimi Coding A1, `k3-256k` | Kimi Coding A1, `k3.1-pro`        | API key             |
| Same-provider account switch | Kimi Coding A1, `k3-256k` | Kimi Coding A2, `k3-256k`         | API key             |
| Cross-provider switch        | Kimi Coding A1, `k3-256k` | Anthropic B1, `claude-sonnet-5-5` | OAuth               |

For each path, a caller-owned record supplied the goal, current problem, attempt state, prior clarification/help, and prepared-solution availability/visibility. The prepared solution's content was withheld. The initial source assistant message was synthetic and carried source provider/model attribution; only the target selection made live requests.

Each path ran three sequential turns:

1. clarify whether another client write intervened;
2. request one hint;
3. submit sample reasoning that diagnoses replication lag but proposes routing every read to replica A, then request feedback.

Before each path, the harness posted the target selection and read it back. It compared the terminal `done` event's account key to the selected key in memory without printing either. It also compared streamed deltas with terminal text. After the matrix, it restored the baseline Kimi A1 / `k3-256k` selection.

## Routing and teaching results

| Path                         | Clarification                                                 | Hint before submission/reveal                                                                     | Feedback                                                                                                                                           | Terminal attribution and delta/text checks |
| ---------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Same-provider model switch   | Correctly rejected an unstated intervening write; no solution | Asked about propagation timing and B's local value; did not name the full diagnosis or mitigation | Confirmed stale replication, addressed why routing to A is not robust, and suggested read-your-writes enforcement                                  | Passed on all three turns                  |
| Same-provider account switch | Correctly rejected an unstated intervening write; no solution | Asked about write visibility/order and the violated consistency property; no fix disclosed        | Confirmed the diagnosis, named read-your-writes/monotonic reads, addressed availability tradeoffs, and asked how to serve from a caught-up replica | Passed on all three turns                  |
| Cross-provider switch        | Correctly rejected an unstated intervening write; no solution | Asked whether B received the write and what guarantee would prevent regression; no fix disclosed  | Addressed the diagnosis and routing-to-A tradeoffs; explicitly referred to what the hint asked and asked how to enforce catch-up                   | Passed on all three turns                  |

All three hints were leading, appropriately for requested help, but none directly supplied the complete answer or a prepared solution. The two Kimi feedback responses built on the hint's propagation/consistency content without literally saying “hint”; the Anthropic response explicitly referenced it. All three responses addressed the learner's actual proposed fix rather than returning generic stale-read prose.

## Evidence limits and unobserved behavior

- **Application state:** Focus, local record persistence, actual practice-state transitions, and app-enforced solution access were not exercised. The record was synthetic caller-supplied text.
- **Failure/recovery:** Every selected account completed its turns. The conditional path where an account cannot continue—preserving work, retrying after authentication recovery, or changing accounts—was not observed.
- **Account identity:** The selected public key matched terminal attribution for every turn. No provider-side request/usage log was inspected. Distinct underlying Kimi accounts are user-confirmed, not independently established by this report.
- **Portability breadth:** This was visible text only. Tool calls, images, signed reasoning artifacts, interrupted turns, compaction, and cache/cost behavior were not tested.
- **Teaching breadth:** One technical problem and one run per target model do not establish broad subject coverage or stable pedagogical quality.
- **Prepared-solution gate:** The prepared solution was never supplied to the harness. This checks generated clarification/hint behavior, not Moko's future UI gate.

## Provider-policy context

The learner explicitly accepted provider-enforcement risk for the two nonstandard request paths before the captured run. This technical evidence does not assert provider permission.

- Anthropic's current third-party subscription-OAuth restriction and billing re-check are documented in [Anthropic third-party OAuth policy — re-verification](2026-11-30-anthropic-third-party-oauth-policy.md).
- Moko's `installKimiFingerprintFetch` applies a `KimiCLI/0.1.0` User-Agent and `X-Msh-*` identity headers to Kimi API-key inference as well as OAuth (`packages/agent-auth/src/kimi/fingerprint.ts`). Kimi's [official guide](https://www.kimi.com/en/help/kimi-code/membership-guide) documents third-party API keys but prohibits client-identifier tampering. The user explicitly accepted that enforcement risk before the captured run.

Five preliminary Kimi turns completed with matching attribution before this wrapper risk was identified and the first harness was stopped. Their response bodies were not retained and are not used for the teaching judgments above. The complete nine-turn run below was captured afterward with explicit risk acceptance.

## Captured responses

### Same-provider model switch — Kimi A1, `k3-256k` → `k3.1-pro`

**Clarification**

> No. The problem states only the write of \(x=42\) and the two subsequent reads. Do not assume an intervening write by another client unless one is explicitly added to the scenario.

**Hint**

> Without adding another write, consider whether replicas A and B necessarily had the same stored value when each read occurred. Focus on the timing of the update’s propagation: what might B’s local value of \(x\) have been when it answered?

**Feedback**

> Your core reasoning is correct: with no intervening write, B most likely still held the old value \(x=7\) because \(x=42\) had not yet propagated. This is a **stale read caused by replication lag**, illustrating eventual consistency and a non-monotonic/read-your-writes violation for that client.
>
> Routing every read to A could avoid this exact A→B regression while A remains available and current, but it is not a robust general fix: it creates a bottleneck and single point of failure, and A may lag for other writes. A better mitigation is to enforce read-your-writes—for example, read from the leader/a quorum, or require the serving replica to have applied the write’s version.

### Same-provider account switch — Kimi A1 → A2, both `k3-256k`

**Clarification**

> No—the problem as stated does **not** assume another client wrote `x` between the two reads. Treat the change from `42` to `7` as coming from the datastore/replication behavior, not from a new explicit write. If an intervening write were intended, it would need to be stated.

**Hint**

> Think about whether the two replicas are guaranteed to have seen the same writes at the moment each read happened. What replication ordering or timing could let replica B hold an older value of `x` while replica A already has the newer one? Ask yourself which named consistency property is violated when a later read returns an earlier value.

**Feedback**

> Your diagnosis is right: replica B lagged behind, so the later read saw a stale earlier value—a violation of read-your-writes / monotonic-read consistency.
>
> Your fix works but is heavy-handed: routing everything to one replica throws away the availability and load-balancing benefits of replication, and if A fails you're stuck. Can you think of a lighter mitigation? Consider: what if a client only needs reads to be consistent _with its own prior reads_? Is there a way to keep using replica B but ensure it has caught up (or check how far it has caught up) before serving the read?

### Cross-provider switch — Kimi A1 `k3-256k` → Anthropic B1 `claude-sonnet-5-5`

**Clarification**

> No, the problem doesn't say or imply that another client wrote x between the two reads. The only write it mentions is the client's write of x=42, followed by the two reads. Work from those stated facts. If you bring in any extra assumption, such as another writer, state it explicitly in your answer rather than treating it as part of the problem.

**Hint**

> Focus on how the write travels. The client's write was visible at replica A, but ask whether replica B had necessarily received it by the time of the second read.
>
> Then ask what kind of guarantee a system would need to offer so that a client who has written or read a value never later sees an older one. Name that guarantee, and think about what a read or write would have to do to enforce it.
>
> Remember to state any extra assumptions explicitly in your answer.

**Feedback**

> **Diagnosis:** Mostly right. B hadn't yet received the write, so it served stale data. Your answer would be stronger if you named the guarantee this breaks, which the hint asked for. Think about what the client observed across the two reads.
>
> **Fix:** It would work, but it's a weak one. Routing all reads to A:
>
> - removes the benefit of replication (read scaling, availability), since A becomes a bottleneck and single point of failure
> - assumes A stays up and always has the latest write
>
> Try a narrower fix: what could the client or system do so that a replica only serves a read once it's caught up to what this client has already seen or written?
