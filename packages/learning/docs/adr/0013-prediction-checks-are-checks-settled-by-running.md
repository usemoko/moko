# Prediction checks are check questions settled by running the code

A **Prediction check** shows the learner a short program and asks what it prints. The learner commits to a prediction, then the sidecar runs the program on the learner's own toolchain and compares the two. It is a check question, not a Practice attempt: it is a `teaching_checks` row with a snippet attached, and its outcome is `answered` or `missed` like any other check. Research: proposal P1-C in `docs/research/2026-12-10-learner-differentiation.md`.

- **It is a check, not a Practice attempt.** Reading code someone else wrote is a quick probe of where teaching should start, not the learner producing work. It has no Prepared solution, hints, Independence or feedback, so it never counts toward Demonstrated or a Sticking point (ADR 0009). Its outcome and Concept tag feed Scope state the same way other checks do (ADR 0005).
- **The prediction is recorded before the run, and once only.** The route that takes a prediction stores it first and only then runs the snippet. A check without a prediction cannot be run, and a recorded prediction cannot be changed. The learner never sees output they have not predicted.
- **The model never sees the output before the prediction.** The tool takes only the question, language, code and an optional tag. The sidecar runs the snippet only after the prediction is stored and keeps the output in `prediction_checks`, outside chat messages and turn context. The tool's instructions tell the model not to state or hint at the output.
- **The comparison is a fixed rule with no model call.** Line endings and trailing whitespace are ignored. Leading and trailing blank lines are ignored. Nothing else is. If the program exits with an error, the output is its stdout followed by the error line (for example `ZeroDivisionError: division by zero`), so a learner can predict a crash.
- **Snippets are model-written, so they are screened.** Before a snippet is shown or run, a fixed check refuses one that imports file, network or process modules, reads environment variables, or runs dynamic code. A refused snippet fails the tool call, and the model gets one retry with the reason. This stops mistakes, not a determined attacker. There is still no sandbox (ADR 0010), but every run gets a stripped environment, with no inherited variables, `HOME` and temp set to the run's own folder, and a 512 MB memory limit, for JavaScript always and for Python where the OS supports it.
- **A snippet that never finishes is a result.** If the snippet runs past five seconds, Moko stops it and the run is `timed_out`. Not finishing is something a learner can predict: the GUI offers "It never finishes" as a fixed prediction, and only that prediction matches a timed-out run.
- **Runs that can't happen don't count.** Until code execution setup is complete, or if the toolchain fails to start, the run is `unavailable` and the check stays pending. The learner sees the setup prompt from executable practice and can re-run, or answer in chat, where `record_check_outcome` settles it as for any check.

Rejected:

- **Recording it as a Practice attempt:** an attempt implies authored work with hints and feedback, and a misread snippet would push a Concept tag towards a Sticking point and Adaptation for something the learner didn't write.
- **Letting the model judge the prediction:** the model would need the real output, which breaks the rule that it never sees the output before the learner predicts. A fixed comparison is also easier to trust than a model's opinion (ADR 0010).
- **Treating a timeout as `unavailable`:** this was the first version. It left checks on loops pending forever and blamed the setup for what the code did.
- **Letting the model supply the expected output:** a model's guess can be wrong, and running the code is the point.

## Consequences

- schema version 24 adds `prediction_checks`, keyed by the check's id.
- A new check question, or a skip, settles a pending Prediction check like any pending check. The GUI then shows the check as closed.
