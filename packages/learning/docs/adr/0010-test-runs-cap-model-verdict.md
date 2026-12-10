# Test runs cap the attempt outcome; the model can only lower it

When a Practice attempt is code and the problem has tests, the attempt gets two verdicts. One comes from running the tests on the learner's own toolchain (a **Test run**), and the other is the model's feedback. A fixed sidecar rule combines them with no model call. Research: `docs/research/2026-12-10-test-vs-model-feedback.md`.

- **The tests set the highest possible outcome.** If every test passes, the outcome is `solved` at most. If some pass, `partial` at most. If none pass, `not_yet`. A timeout counts as `partial` at most, never `not_yet`.
- **Performance tests are a separate kind of test.** Only problems whose stated goal includes efficiency have them. A failed performance test limits the outcome to `partial` at most; it can never push it down to `not_yet`. A performance test's budget is set relative to the hidden solution, not as a fixed number of milliseconds. When the problem is proposed, the sidecar times the hidden solution on the learner's toolchain and sets the budget to a generous multiple of that time, so slow hardware doesn't fail the learner. If timing that baseline fails, or is too noisy, the performance tests are dropped. Feedback on a failed performance test must name the input size involved.
- **The model can only lower the outcome.** The final outcome is the lower of the test limit and the model's outcome. To lower it, the model must attach a misconception note. This catches code that passes the tests but is misconceived or hard-codes the answers.
- **Environment failures don't count against the learner.** If the toolchain is missing, the run times out before the tests start, or the test files fail to compile, the run is marked `unavailable` and the model's outcome is used on its own. The learner sees this as a setup problem and can re-run. A compile error in the learner's own code is a failure, not `unavailable`.
- **Model-written tests count only once the hidden solution passes them** on the learner's toolchain when the problem is proposed. Tests it fails are dropped.
- **Hidden tests stay hidden.** The model sees only how many hidden tests passed, never their contents (ADR 0001). A failed hidden test can still lead to a hint, as long as the hint doesn't reveal the test's inputs or expected output. Feedback must address every failing visible test and must never say a failing test passed.
- **Re-runs are appended, and the latest one counts.** Each run is a new record and is never edited. The outcome uses only the most recent run, so from the learner's side a re-run replaces the earlier one while the history is kept.
- **Disputes are Corrections.** If the learner or the model disputes an outcome, a Correction is added that refers to the run (ADR 0003). Adaptation then re-runs from the Correction (ADR 0009).

Rejected:

- **The tests always win:** a hard-coded or misconceived solution would count as Demonstrated.
- **The model always wins:** the tests would only advise, so they couldn't stop the model from being too generous.
- **A weighted score:** it can't be traced to a cause, the same reason numeric scales were rejected in ADR 0006.

## Consequences

- Test runs become part of what Scope state is built from (ADR 0005). Demonstrated (ADR 0009) gets harder to reach on code problems, which is intended. Whether an attempt was Independent or Assisted stays separate from its outcome.
- Running anything needs the one-time initial setup to be done first: the toolchain is detected, the learner consents to running code locally, and the runner's location is set. Until then, executable practice is unavailable.
