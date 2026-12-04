# Teaching policy is a few bounded dials, and only the learner can pick a waiver level

The Teaching policy is five Teaching dials with ordered levels: guidance, sequence, hint start, questioning and depth (D1–D5 from the structured-policies research). There is one full set per Project or Standalone chat plus sparse deltas per Concept tag, and it is stored as append-only full snapshots. No free text in the policy reaches the prompt. Waiving part of the Tutor constitution's waivable tier is a learner-only level on a dial (for example questioning `none`), not a separate flag. Generation and adaptation can never choose those levels, and the sidecar rejects any write that tries.

Named methods (Socratic, worked-example and so on), numeric scales and free-text policies were rejected. Named methods are just bundles of dial levels. Numbers have no meaningful "one step" for adaptation and mean nothing to learners. Free text can't be checked against the constitution. Separate waiver flags were rejected because they give two mechanisms to explain, render and validate.

## Consequences

- Defaults reproduce today's Teaching bullets: independent_problem, explain_first, method hint, low questioning (at most one check first), brief depth. Bottom-out stays the recorded Reveal and is never a dial level.
- Dials declare the turn modes they apply in. The policy has no per-mode fields.
- Every value records its source (default, generated, adapted or learner) and the ids it cites, so a Correction can retract a value. Confidence is derived from the citations and not stored.
- Precedence: tag Learner override > scope Learner override > dial-linked Stated entry (global, see the amendment to ADR 0004) > adapted > generated > default. A learner-sourced value locks that dial against generation and adaptation.
- Scope and tag overrides stick until removed. A chat request becomes sticky only when the learner asks for it to persist. It is then recorded by an in-turn note quoting them, with a "Noted" undo cue. Other requests apply to that turn only.
- Each version stamps the constitution version, the policy schema version, its trigger, the generating model and the objective analysis. Each turn records the policy version it ran under.
- On a tag merge, a learner-set delta wins. If both tags have one, the target's value is kept and the dropped one is shown. Otherwise the generated or adapted deltas are reset to the scope default.
