# Stated and observed learner profile, scored by the sidecar

The global Learner profile holds two kinds of entry. A Stated entry is what the learner said: background, explanation preferences, interests for framing. An Observed entry is what Moko inferred: how teaching lands, or background worded as familiarity. Observed entries cite attempt or message ids.

## How entries are written

The model proposes entries only through a capped in-turn teaching note (at most one per turn, no extra provider call). The sidecar validates the cited ids and derives a categorical confidence from them:

- tentative: evidence from one chat
- supported: evidence from two or more chats

The model never sets confidence. It may rewrite entries only to reconcile two active entries that conflict or overlap. The merged result is a new Observed entry that cites both. The originals stay as its sources, and the learner can undo the merge. Learner-stated facts can be imprecise too ("new to SQL" next to demonstrated joins), so the learner is not asked to arbitrate. Freer rewriting was rejected because profiles rewritten by an LLM drift (GenMentor). A purely rule-based scorer was rejected because it can't see patterns such as "asks for code examples".

## Consequences

- Profile entries never count as learning evidence and never appear in Focus recaps or progress. Demonstrated knowledge stays scope-level, in attempts. There are no misconception or difficulty labels.
- Entries take effect immediately and are visible with an undo:
  - Stated entries take effect at once.
  - Observed entries take effect once supported and show as tentative until then.
- Edits overwrite and deletes are real. A dismissed Observed claim leaves an evidence-free marker so it isn't inferred again. An entry whose sources are all deleted is dropped.
- Staleness, not decay:
  - Observed entries go stale after 90 days without fresh evidence, Stated entries after 180 days.
  - Stale entries leave the prompt until the learner reconfirms them, or says or shows them again in chat.
- A hard cap (about 12 Stated and 8 Observed short entries) keeps every active entry in every turn prompt without retrieval.

## Amendment: dial-linked Stated entries

Amended by ADR 0006 (teaching policy schema). A Stated entry may carry one Teaching dial and level. It gets one from the in-turn note that records it, quoting the learner, or from the learner in the profile UI. The level then applies in every Project and Standalone chat as a learner-sourced value, learner-only waiver levels included. Scope and tag Learner overrides still beat it. It follows the 180-day staleness rule and stops applying while stale. Observed entries never carry a dial link. Entries without a link remain framing-only.

## Amendment: profile leaves without its own confirmation

Unlike Project source excerpts and Reused attempts (ADR 0001), the Learner profile needs no first-send confirmation. Every turn, and the policy-generation call (ADR 0007), sends it to the Selected provider account, the same way in Projects and Standalone chats. ADR 0001's Project × account × kind confirmation still covers sources and Reused attempts only. This was chosen over a per-account or per-Project gate. Entries are short, learner-visible and undoable when created, and the profile is global by design, so a per-Project gate would ask the learner to approve the same entries again in every scope.

What keeps this safe:

- **Only text leaves.** The sidecar sends an entry's wording and its confidence. Cited ids and the attempts or messages they point to stay local, so an Observed entry resting on another Project is not a Reused attempt.
- **Wording is checked.** When the sidecar validates the in-turn note, it drops a proposed entry, with no retry, if the entry contains a Project name, a Project source title, or an 8+ word verbatim overlap with a cited attempt or message. Paraphrase is accepted as residual risk.
- **A global pause.** One learner switch stops all entries from being sent and makes dial-linked Stated entries stop applying. Entries are still collected while paused. The profile doesn't trigger policy generation while paused, and resuming doesn't rerun it.
- **Disclosure, not a dialog.** The profile view always names the Selected provider account and links its training settings. The in-chat note for the learner's first entry adds one sentence saying the profile goes with every turn.
