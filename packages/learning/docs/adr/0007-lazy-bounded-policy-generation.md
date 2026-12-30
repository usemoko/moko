# Teaching policy generation is lazy, and the sidecar bounds what the model proposes

A new Project or Standalone chat starts on the default Teaching policy with no model call. Generation runs only once there is something to cite: Reused attempts become available to the scope, or the Learner profile holds Stated background or Observed entries at the first turn. It is one non-streaming, schema-forced call on the Selected provider account, modelled on Project drafting. It runs in the background, and turns never wait for it. The model writes the objective analysis and proposes dial levels with citations. The sidecar keeps only values inside fixed bounds:

- each value is at most one step from its default
- adding support needs at least one cited Stated background entry, Observed entry, or partial or not-yet Reused attempt
- reducing support needs at least two cited Independent solved Reused attempts, and a profile entry alone never counts
- no learner-only levels, and no learner-locked dials

Several alternatives were rejected:

- **Rules only:** rules can't relate prior-knowledge tags from another Project to this scope's concepts.
- **Unbounded model output:** this is the GenMentor pattern, where a model's guesses become state.
- **Named templates:** these are just bundles of dial levels and drop per-tag deltas.
- **A call on every creation:** the dial defaults already sit at the low-support end, so with nothing to cite the call usually spends the learner's quota to reproduce the defaults. Reused attempts are often consented only after creation anyway.
- **Folding generation into the Project draft call:** the draft comes before the learner edits and accepts the goal, and Projects that were never drafted would get nothing.

## Consequences

- Inputs:
  - the goal and path, or the Standalone topic
  - the scope's current Concept tags
  - the prior-knowledge section under its existing caps
  - active profile entries
  - the locked dials

  Only Stated background and Observed entries can be cited to move a dial; other entries stay framing-only. The objective analysis is capped at about 800 chars. Sending profile entries is subject to the profile-consent decision.

- The first generation sets only scope-wide dials and never creates Concept tags. Generation reruns on a goal edit or when Reused attempts newly become available, and a rerun may set deltas on tags that already exist. Profile edits don't rerun it. A rerun replaces only the generated layer.
- Invalid values are dropped one by one. If the call fails or nothing valid is left, the current version stays, the failure is logged on the scope, and nothing retries until the next trigger. The learner never sees an error.
- A generated version applies without the learner's approval. It shows in the policy view with its reasons, and a single cue appears the first time.

## Amendment: tags seeded from a direction

Generation still never creates Concept tags, but accepting a direction's graph revision does. Moko seeds each Milestone's Concept tags into the Project's tag list (see ADR 0005), so they are among the scope's current Concept tags that generation sees and may set deltas on. Steps on a flat path still create no tags.
