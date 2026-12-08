# Adaptation is rule-only and moves one dial step per Concept tag

After a Teaching policy exists, in-scope learning changes it only through **Adaptation**. These are fixed sidecar rules over Scope state that make no model call. They run when a turn's evidence commits, or when a Correction is written, and any change applies from the next turn. Adaptation reads only Practice attempts that are in this scope and have a Concept tag. Reused attempts, untagged older attempts, checks, skips and the number of hints taken don't count. Adaptation moves only D1 guidance and D3 hint start, and only as per-tag deltas.

- **Sticking point:** at least 2 of the last 3 attempts on the tag are partial or not yet. This adds one step of support. If those attempts were Assisted, D3 moves, so the first hint is stronger. If they were Independent, or mixed, D1 moves, so problems get more scaffolded.
- **Demonstrated:** the last 2 attempts on the tag were both Independent and solved. This removes one step, from D1 first and then from D3.
- **Overflow:** if the chosen dial is at its end, or the learner has locked it, the other dial moves instead. If neither can move, nothing changes.
- **Fresh window:** only attempts made after the last move on that tag count toward its next move. This is the hysteresis.
- **Range:** dials can move through their full range, except levels only the learner can choose. Values never decay with time.

Several alternatives were rejected:

- **Model-assisted adaptation:** it spends the learner's quota mid-session, adds a way to fail, and repeats the GenMentor risk of a model's guesses becoming state. Generation already covers the cases where judgement is needed, such as relating prior knowledge across Projects.
- **Adapting D2, D4 or D5:** attempt outcomes don't measure sequence, questioning or depth, so a move couldn't be traced back to its cause.
- **Scope-wide moves:** struggling on one concept would change how every other concept is taught.
- **Counting checks, skips or hint counts:** checks follow teaching, skips are the learner steering, and hint use is already captured as Assisted.
- **Adding support after one bad attempt, or a cooldown timer:** the first reacts to a single slip, and the second stalls a learner who is clearly stuck.

## Consequences

- A Correction re-runs the rule for its tag. If a past move no longer meets its threshold, a snapshot restores the earlier level (trigger `correction`).
- Every move writes a policy snapshot (trigger `adapted`) that cites the attempts behind it. The thresholds are at least as strict as generation's bounds, since reducing support needs 2 Independent solved attempts.
- The learner sees a short note in the chat on the next turn, with the reason, the attempts behind it, and an undo button. Undo puts the dial back by writing a tag Learner override at the earlier level, which locks the dial.
- The policy view shows each dial's history of changes with a reason built from a template. There's no "restore an old version" option; the learner changes things through overrides. Full snapshots are kept for evaluation.
- Focus refresh, session end and goal edits don't run adaptation. A goal edit reruns generation, which replaces only the generated layer.
