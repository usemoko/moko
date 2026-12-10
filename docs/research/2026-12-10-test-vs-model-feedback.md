# Test results vs. model feedback: which wins?

Status: research, 2026-12-10. Answers open Maintainer decision 4 in `2026-12-10-learner-differentiation.md`. Changes no code.

Legend: ✅ = verified against the primary source this session. 🔎 = cited from the paper or docs but **not re-fetched this session**. Confirm before quoting it in an ADR.

## TL;DR

**Don't pick a single winner. Record two separate verdicts and combine them with a fixed sidecar rule.**

- Test results are **sidecar-written evidence about behaviour**. The model never writes them and cannot override them.
- The model's feedback is **judgement about understanding and quality**. It explains the test results and never contradicts them.
- **Attempt outcome** (`solved | partial | not_yet`) comes from a deterministic rule over both:
  - The model can lower an outcome that tests support. For example, tests pass but the code shows a misconception, so the outcome becomes `partial`, and the model must give a misconception note.
  - The model can never raise an outcome above what valid tests allow.
- A run that **didn't produce a valid result** (environment, toolchain or compile failure in the harness) does not count as a test failure. The outcome falls back to the model alone, and the attempt is flagged `tests: unavailable`.
- **Model-generated tests count only after a check against the Prepared solution.** The hidden solution must pass them in the learner's environment before the learner sees the problem. Tests that fail this check are dropped, and the problem falls back to model-only grading.

## Today in moko

- `propose_practice_problem` stores a statement, a hidden `solution`, optional `solutionPassageIds`, and 1–2 tags (`packages/agent/src/routes/chat/learning-tools.ts:163-188`).
- `give_attempt_feedback` binds to one `attemptId` and records `text` plus an outcome (`solved | partial | not_yet`) and an optional one-line misconception note (`learning-tools.ts:219-244`). The outcome is entirely the model's opinion.
- **ADR 0005:** Scope state is derived from attempts and Corrections. The outcome and misconception note are anchored to the Prepared solution.
- **ADR 0009:** Adaptation reads outcome × help kind (Independent/Assisted). "Demonstrated" means 2 Independent solved attempts in a row. "Sticking point" means at least 2 of the last 3 attempts were partial or not_yet.
- **ADR 0001 and ADR 0003:** corrections are append-only, the prepared solution never leaks, and feedback is task-focused.
- **Maintainer decision 3:** there is no bundled sandbox. Code runs on the learner's local toolchain.

This last point matters because a failure can come from the learner's machine rather than from their code.

## The disagreement cases

| Case | Tests                                                                                                                         | Model judgement                            | Recommended outcome                                                                                                                                       |
| ---- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A    | pass                                                                                                                          | sound                                      | `solved`                                                                                                                                                  |
| B    | pass                                                                                                                          | misconception, hard-coding, or tests gamed | `partial` and a misconception note is required. The model explains why.                                                                                   |
| C    | pass                                                                                                                          | style or efficiency nits only              | `solved`. Nits go in the text (task-focused, ADR 0003).                                                                                                   |
| D    | fail (some)                                                                                                                   | thinks code is right                       | Tests stand, so at most `partial`. The model must explain the failing case. The learner can dispute it, and the dispute becomes a Correction (see below). |
| E    | fail (all), but the cause is the harness (no interpreter, compile error in the test file, timeout, encoding or newline issue) | any                                        | `tests: unavailable`. The outcome uses the model alone, and the GUI shows the environment problem.                                                        |
| F    | fail on output-format trivia (for example a trailing newline)                                                                 | right idea                                 | `partial`. Feedback names the format issue, like check50's `Mismatch(help=…)`.                                                                            |
| G    | tests generated and unvalidated                                                                                               | any                                        | Treat as case E.                                                                                                                                          |

## Options compared

1. **Tests always win.** The outcome is pass/fail only. Exercism's test runner works this way: the status is `pass`, `fail` or `error` ✅ [1]. The model gives commentary only.
   - Pro: objective, and the model can't flatter the learner.
   - Con: case B counts as "demonstrated" in ADR 0009, even though passing tests doesn't mean the learner understands the concept.
   - Con: cases E and F punish the environment rather than the learner.
2. **Model always wins.** Tests become context for the model only.
   - Con: this throws away the main reason for running tests. A model can talk itself past a red test, and LLM feedback is known to have reliability problems [8]. (Note: [8] reviews pre-LLM tools and does not discuss LLMs; it only shows that automated feedback mostly flags mistakes rather than guiding next steps. The LLM-reliability point is unsourced here.) ❌
3. **Two verdicts, combined by a fixed rule (recommended).** Tests set the ceiling on the outcome, and the model can only move it down. This matches how established graders keep these channels apart:
   - Gradescope keeps per-test results with a separate `score`, `output` and visibility ✅ [2]. Its docs don't say how manual grading combines with autograder scores, so that part is unverified.
   - check50 attaches `help` hints to failures and skips dependent checks when their dependency fails ✅ [3].
   - CodeGrade and nbgrader both combine automatic and manual grading in the product ✅ [4][5]. CodeGrade links each AutoTest category to a rubric category; AutoTest fills automatic categories and graders fill manual ones, and the rubric points (not AutoTest weights) set the grade. nbgrader gives autograded tests and manually graded cells separate points and exports a combined score.
   - Boot.dev lesson pages say a submission passes only if console output or function return values match the expected values exactly ✅ [6]. No platform-level grading doc was found, so this rests on lesson text only.
4. **Weighted score.** Rejected. It adds numbers that mean nothing to learners, which ADR 0006 already rejected for dials.

## Recommended model

### Data shape (additive, on the attempt)

```ts
type TestRun = {
  runId: string
  attemptId: string
  source: 'prepared' | 'generated_validated' // unvalidated tests never count
  harness: 'ok' | 'env_error' | 'timeout' | 'compile_error'
  // compile_error = error compiling the learner's code. That is a learner failure, unlike env_error.
  cases: { id: string; visible: boolean; status: 'pass' | 'fail' | 'error'; message?: string }[]
  toolchain: { command: string; version?: string } // for diagnosis, never sent as evidence
  ranAt: string
}

type AttemptVerdict = {
  tests: 'all_pass' | 'some_fail' | 'none_pass' | 'unavailable'
  modelOutcome: 'solved' | 'partial' | 'not_yet'
  outcome: 'solved' | 'partial' | 'not_yet' // derived by the sidecar, never written by the model
}
```

### Rules (sidecar, deterministic, no extra model call)

1. **Ceiling from tests:**
   - `all_pass` → solved
   - `some_fail` → partial
   - `none_pass` → not_yet
   - `unavailable` → no ceiling
2. **Combining the two:** `outcome = min(ceiling, modelOutcome)`. If `modelOutcome` is below the ceiling, the model must give a misconception note. Without one, the sidecar rejects the write (`ERR_MALFORMED`).
3. **The model receives test results as data**, the same way other evidence is treated as data (ADR 0003).
   - It sees the names and messages of visible cases.
   - It sees hidden cases only as a count and a pass/fail tally, never their contents. This follows Gradescope's `hidden` visibility ✅ [2] and keeps hidden tests as close to the solution as ADR 0001 requires.
   - The tool prompt says feedback must explain every failing visible case and must never claim a failing case passes.
4. **Environment failures:**
   - Classify `harness != ok` from exit codes and runner output, before any judgement about the learner's code.
   - Show it to the learner as a setup problem, with the toolchain command.
   - Allow a re-run without a new attempt, so the Attempt doesn't count twice for ADR 0009.
5. **Generated tests:** run them against the Prepared solution on the learner's toolchain when the problem is proposed. If any fail, drop them and record `source` as absent. At least one visible case is recommended, so the learner can run it themselves.
6. **Disputes and Corrections:**
   - If the learner or the model later decides a test was wrong, an **appended Correction** records the corrected outcome and cites the `runId`. The run itself is never edited (ADR 0001/0003).
   - Under ADR 0009, a Correction re-runs adaptation for that tag.

## Interactions with ADRs

- **0001:** hidden tests are secret material, like the Prepared solution. Keep them out of reads, SSE and the model request while practice is unfinished. Only aggregates leave the sidecar.
- **0003:** "claims about the learner grounded in attempts" becomes stronger, because test runs are hard evidence. "Task-focused feedback" fits Hattie & Timperley's task and process levels ✅ [7]. Append-only corrections cover disputes.
- **0005:** add `TestRun` to the projection inputs. The projection shows `tests` next to outcome and help kind. It still never says "demonstrated".
- **0009:** "Demonstrated" (2 Independent solved) becomes harder to reach because of the ceiling. That is intended. Case B stops gamed passes from removing support. An Assisted attempt with all tests passing is still Assisted: help kind stays separate from the outcome.

## Learning-science notes

- Hattie & Timperley (2007): feedback works best at the task, process and self-regulation levels, and worst at the self level ✅ [7]. Test results are task-level. Model text should add the process level, meaning why it failed.
- Shute (2008): formative feedback should be specific, explain the error, and avoid comparing the learner with others or grading their person ✅ [9] (Shute's abstract: formative feedback should be nonevaluative, supportive, timely and specific). This supports explaining failing cases rather than showing a bare red/green.
- Keuning, Jeuring & Heeren (2018): most automated programming-feedback tools give "knowledge about mistakes", and fewer help the learner fix the problem or take a next step ✅ [8]. (Covers 101 tools, classified with Narciss's categories. "Mostly from test-based checks" is from the paper body and was not re-checked, so it is dropped here.) This supports pairing tests with model explanation, not choosing between them.

## Open questions

1. Should a rerun after an env fix replace the attempt's run, or append a new run with the latest valid one winning? The recommendation is to append, so the latest valid run wins.
2. Performance or timeout tests: should they count toward the ceiling, or only feed the text?
3. Should hidden-test failures produce a learner-visible hint (a check50-style `help`) without revealing the case?
4. Where does the runner live? The sidecar already owns processes (ADR `docs/adr/0001-isolate-native-development-tooling.md`). It needs a consent prompt before running learner code locally.
5. Unverified: how Gradescope combines (CodeGrade: see [4]; rubric points win over AutoTest weights) manual and automated scores. Read the docs before relying on either as precedent.

## Sources

1. Exercism, Test Runner interface (`results.json` statuses) ✅ https://exercism.org/docs/building/tooling/test-runners/interface
2. Gradescope Autograder specifications (`score`, `visibility`, `output`) ✅ https://gradescope-autograders.readthedocs.io/en/latest/specs/
3. CS50 check50, Writing checks (`Failure`, `Mismatch(help)`, dependencies) ✅ https://cs50.readthedocs.io/projects/check50/en/latest/check_writer/
4. CodeGrade documentation, AutoTest overview and best practices (rubric categories) ✅ https://docs.codegra.de/user/autotest/overview.html, https://docs.codegra.de/guides/autotest-best-practices.html
5. nbgrader documentation, Creating and grading assignments ✅ https://nbgrader.readthedocs.io/en/stable/user_guide/creating_and_grading_assignments.html
6. Boot.dev lesson text, "2 types of coding lessons" ✅ (lesson page only; no official grading doc) https://www.boot.dev/lessons/3968faa9-bd13-453e-a13e-a135c57e730f
7. Hattie, J., & Timperley, H. (2007). The Power of Feedback. _Review of Educational Research_, 77(1), 81–112. doi:10.3102/003465430298487 ✅
8. Keuning, H., Jeuring, J., & Heeren, B. (2018). A Systematic Literature Review of Automated Feedback Generation for Programming Exercises. _ACM TOCE_, 19(1), Article 3, 1–43. doi:10.1145/3231711 ✅
9. Shute, V. J. (2008). Focus on Formative Feedback. _Review of Educational Research_, 78(1), 153–189. doi:10.3102/0034654307313795 ✅
10. moko: `packages/agent/src/routes/chat/learning-tools.ts`, `packages/learning/docs/adr/0001,0003,0005,0006,0009`, `docs/research/2026-12-10-learner-differentiation.md` ✅

## Maintainer decisions (2026-12-10)

1. **Re-runs replace the earlier run** for the same attempt; only the latest TestRun counts toward the verdict.
2. **Timeout/performance tests capping the outcome:** undecided. Provisional default: a timeout caps at `partial`, never `not_yet`; separate performance tests are out of scope for v1. Revisit with usage data.
3. **Failed hidden tests may produce a hint** as long as the hint doesn't disclose the test's inputs or expected output.
4. **Runner location and local-execution consent are part of a one-time initial setup.** Executable practice stays blocked until setup is complete (toolchain detected and consent given).
