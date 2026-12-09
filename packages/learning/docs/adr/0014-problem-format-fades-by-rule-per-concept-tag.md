# Problem format fades by rule per Concept tag

Amends [0009](0009-rule-only-adaptation-per-concept-tag.md).

A Practice problem now has a **Problem format**, one step on a fixed ladder: worked example → Parsons problem → completion problem → blank problem. The format a fresh problem must use is derived from Scope state and the tag's D1 guidance level by fixed sidecar rules. No model call chooses or moves it, and no format state is stored apart from the format each problem was posed in.

- **Rung from D1:** D1 `worked_example` gives a worked example (a worked, similar case shown beside the problem). D1 `completion` gives the middle of the ladder. D1 `guided_problem` and `independent_problem` give a blank problem. D1 still moves only by the 0009 rule, so the ladder fades on Demonstrated and returns on Sticking point without a new dial.
- **Middle step:** on the D1 `completion` rung, the format is Parsons (reorder the given lines) or completion (fill the blanks in a partial solution). It is derived from the tag's latest attempt on a Parsons or completion problem, counting only attempts made after the last worked-example or blank attempt on the tag. With no such attempt it is Parsons. After an Independent solved Parsons attempt it is completion. After a partial or not yet completion attempt it is Parsons. Otherwise it repeats the latest attempt's format.
- **Which tags count:** the same attempts as 0009: Practice attempts in this scope with the tag. Reused attempts, checks, skips and hint counts don't count.
- **Several tags:** a problem with several tags uses the most supported of their formats. A problem whose tags are all new to the scope uses the scope's D1 level, with no attempts behind it.
- **Prompt and validation:** the practice turn prompt lists each scope tag's required format. `propose_practice_problem` must carry the payload for the required format, and the sidecar rejects it otherwise. A worked example carries a separate worked statement and solution. A Parsons problem carries the Prepared solution's lines in order, and the sidecar shuffles them. A completion problem carries a skeleton with blanks, and the sidecar checks that filling its blanks can produce the Prepared solution.
- **Answers stay source:** a Parsons answer is the lines in the learner's order, and a completion answer is the skeleton with the blanks filled. Both are stored as the draft and response text, so test runs and feedback treat them like a blank answer.

## Interaction with D1, D3 and Learner overrides

- A D1 Learner override fixes the rung. On the `completion` rung the middle step stays derived, so a learner who locks D1 there still moves from Parsons to completion.
- D3 hint start is unaffected. Hints work in every format, and hint use still makes an attempt Assisted, which stops it from moving the middle step forward.
- The 0009 Overflow rule is unchanged. The middle step isn't a dial level, so a Demonstrated or Sticking point move never stops at it.

## Undo

Undoing a D1 move writes the earlier D1 level as a tag Learner override, as in 0009, and the format follows that level on the next problem. The middle step writes no snapshot or note, so it has nothing to undo. Correcting an attempt's outcome changes the projection, so the next problem's format reflects the corrected outcome. A problem already posed keeps its format.

Several alternatives were rejected:

- **A sixth dial for format:** it would duplicate D1, which already describes scaffolding, and need its own adaptation rows, notes and undo.
- **Letting the model pick the format:** it repeats the 0009 objection to model-assisted adaptation, and the step couldn't be traced back to attempts.
- **Counting worked-example attempts toward the middle step:** studying a worked case isn't evidence of producing the code.
