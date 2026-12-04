# No tutor persona: the Teaching policy renders deterministically into a per-turn prompt

The original brief asked for a tutor persona generated from the learner's situation. Moko has no persona layer. The Tutor constitution fixes identity and register. The Teaching policy reaches the model only as fixed, hand-written sentences, one per Teaching dial level, kept in app code under a renderer version. Only the dials that apply to the turn mode are emitted, so the rendered policy is at most five sentences. The system prompt is rebuilt from scratch on every turn.

Several alternatives were rejected:

- **A deterministic tone paragraph:** the policy has no tone dial, so this would only restate the dials. It would also add a layer to version and explain.
- **A cached model-written persona:** this puts free text in the prompt, which the policy schema excludes. It also brings back the measured persona-drift and sycophancy risks.
- **Raw dial levels as key/values:** the model would have to interpret enum names. Research found raw structured data less effective than prose.
- **Persona prompts in general:** they show no measured gain over no persona. Measured gains come from behavioural specification and structured learner context.

## Consequences

- The policy's objective analysis is for the policy view and evaluation only. It never reaches the turn prompt.
- **Active Concept tags** are the tags of the unfinished or just-submitted Practice problem, or of the attempt under Focus discussion. They select which per-tag dial deltas apply and which scope-state facts are rendered (the last few attempts per tag). Otherwise the turn uses the scope-wide dials, and only the tag list is shown.
- **Layout:**
  1. the constitution, which states the priority rule constitution > turn mode/tools > learner request > policy in words
  2. the tool protocol for the turn mode
  3. the rendered policy
  4. data sections: profile, Project or topic, scope state, Reused attempts, sources, practice
  5. the turn directive, last

  Priority comes from the stated rule, not from position, so the directive keeps its recency benefit.

- Each section has a fixed cap with deterministic truncation, most recent first. There is no global token budget.
- Each assistant message stores:
  - the constitution version and the renderer/tool-protocol version
  - the policy snapshot id
  - the turn mode
  - the active tags
  - the ids of the profile entries and attempts that were rendered

  It never stores prompt text. A turn is explained by re-deriving it from those immutable sources.

- A one-turn learner request ("just explain", "quiz me first") is applied by the model under the constitution's rule. Nothing is stored or re-rendered. Sticky requests stay Learner overrides.
- Rendering doesn't depend on the model, so a change of Selected provider account needs no re-rendering or re-validation of the policy.
