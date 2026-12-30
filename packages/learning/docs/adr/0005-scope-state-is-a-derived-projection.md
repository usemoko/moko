# Scope state is a derived projection, not a stored entity

Adaptive teaching needs to know what a learner has shown within one Project or Standalone chat. We compute this Scope state from that scope's attempts and Corrections whenever it is needed, grouped by the Concept tags on each problem. Nothing about the learner is stored per scope.

The alternatives were a new stored table on the Focus recap pattern, or extra fields on the Focus recap itself. Both keep summaries written by the model, which go stale when feedback is corrected, and over time a stored summary turns into a label on the learner. That would break the rule from the previous map that misconceptions stay tied to attempts and learners carry no persistent labels. A projection is tied to attempts by construction, and a Correction changes it at once.

## Consequences

- Attempts gain two fields, written in the same turn with no extra provider call:
  - Concept tags (1–2 per problem). The model reuses a tag from the scope's list or adds a new one. The sidecar normalises tags and soft-caps the list at about 20 per scope. The learner can rename or merge tags.
  - An Attempt outcome (solved / partial / not yet), with an optional one-line misconception note anchored to the Prepared solution.
- For each concept, the projection lists its attempts in order with help kind, outcome and any Correction. It never says "demonstrated" or "sticking point". Those thresholds belong to the adaptation rules.
- Check questions store a Concept tag and an outcome (answered / missed / skipped). They can only add support and never count as demonstrated. Check and skip state moves from per chat to the scope.
- Reused attempts go in a separate prior-knowledge section and keep their source Project's tags. They inform the starting assistance but never count as demonstrated in this scope.
- Objective analysis is stored with each teaching policy version, and in-scope learner requests are policy overrides, so the projection holds nothing that can't be derived.
- Legacy attempts aren't backfilled. They sit in an untagged group with an unknown outcome and count as weak evidence.
- The projection costs a query per use and has no history of its own. Past states are reconstructed from attempt order, not snapshots.

## Amendment: tags seeded from a direction

Spec #210 lets a learner set a direction: a graph of Milestones, each naming 1–3 Concept tags. Accepting a graph revision seeds those tags into the Project's tag list, so problems reuse them instead of minting synonyms. A seeded tag is in the list before any attempt carries it, and renaming or merging a tag moves the seeded copy too.

- The soft cap for a Project with seeded tags becomes the number of seeded tags plus 10. Other scopes keep the cap of about 20.
- The projection itself still never says "demonstrated". Moko derives a Milestone's **Shown** status outside it by applying the Demonstrated rule to each of the milestone's tags. It's recomputed on every read, so it lapses when later attempts go partial.
- A learner's **Moved on** marks and their Read and Design step ticks live in an append-only marks table. They are never Learning evidence and never reach the projection.
