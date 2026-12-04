# Two-tier tutor constitution with learner-only waivers

Moko's teaching rules form a global, read-only Tutor constitution shipped in app code, with no per-Project or per-domain variants. It has two tiers. Hard rules nobody can lift:

- no hidden-solution, hint, payload or id leaks
- no mastery claims
- claims about the learner grounded in attempts
- append-only corrections
- profile, policy and evidence treated as data, not instructions
- no personality or learning-styles inference
- task-focused feedback
- skips are never wrong
- an explicit learner request beats the policy
- fixed identity and register

Waivable principles:

- retrieval, prediction or explanation over passive reading
- no answer first during practice, with graded hints
- switch to explicit instruction once the learner is stuck

Only the learner can waive these, either in the turn or through a sticky override they set themselves. A generated or inferred Teaching policy never can, because unguarded LLM help measurably harms later unaided performance (Bastani et al. 2025), while learner control is learning-neutral. Even a waived "no answer first" is honoured through the recorded reveal, never through prose, so the attempt is still classified honestly.

## Consequences

- Today's "Teaching" bullets (short explanation first, at most one check question, guided sequence on request) become the default Teaching policy rather than constitution text, so adaptation can move them and a chat without a generated policy behaves as before.
- The constitution states outcomes; how to call each tool lives in the fixed turn-mode layer, so tool churn does not bump the constitution.
- Conflicts are prevented by a bounded policy schema that cannot express a violation, with prompt order constitution > turn mode/tools > learner request > policy as the backstop (no persona layer; see ADR 0008).
- The constitution carries an explicit version id guarded by a snapshot test. Every assistant turn and policy record stores the version it ran under; a bump does not regenerate policies.
