# The tutor proposes Path revisions; the learner accepts them

When a learner names a goal, the tutor should plan before it teaches (research note `docs/research/2026-12-12-goal-first-curriculum-planning.md`). Moko already had the plan: a **Project**'s **Suggested path**. It was drafted once from the goal text alone and froze there, since no tool could change it.

So the path stays a short plan of one to five steps, and the tutor gains one tool, `propose_path_update`, in normal-mode turns of a Project chat. It stores at most one pending **Path revision** per Project; a newer one supersedes it. The learner sees the suggestion as a card in chat, with the reason, and is asked to read it over: use it if it fits, or tell the tutor what's missing or should change. "Suggest a change" puts the cursor in the composer; the tutor answers with a revised suggestion that replaces the waiting one. The API can also dismiss a suggestion, but the chat card doesn't offer that. The path changes only on acceptance. Every change to the path, from the learner's edit dialog or an accepted revision, is appended to the path's history with its source.

The tutor may propose without being asked, whenever what it learns changes the plan. Until it has suggested a path in a Project, it is told to first ask where the learner stands: the gap as they see it, the weak spots they know of, or a self-assessment in their own words. That's one or two open questions, not quiz questions, and "skip" counts as an answer. Then it proposes a path. The project draft also now sees the learner's **Stated entries** and phrases steps as things the learner will be able to do or show.

## Considered options

- **A full curriculum up front.** It shows the whole road, but a model-written syllabus in an unfamiliar domain can be confidently wrong, and a distant goal alone doesn't motivate. Rejected.
- **The tutor rewrites the path silently.** No friction, but the learner loses ownership, and it blurs with **Adaptation**. Rejected for the same reason ADR 0007 bounds what generation may write.
- **Revise only when the learner asks.** Safe, but a stale path is what we have today. Rejected; the learner's review (use it, or ask for a change) is the check on unprompted proposals.
- **Tutor proposes, learner accepts (chosen).** Same shape as Claude Code's plan approval and Moko's own "Suggest path update" in the edit dialog.

## Consequences

- Path steps stay plain text. They create no **Concept tags** (ADR 0007 stands), so Moko shows no per-step progress: where the learner is on the path is not computed.
- The opening check is a conversation, not an assessment. Nothing it surfaces is recorded as **Learning evidence**.
- A Project filed by the agent starts with an empty path; its next turn gets the same opening check and a request for a path.
- A learner edit to the path drops any pending suggestion, so accepting an old suggestion can never overwrite a newer edit.
- A suggestion is saved only when its turn completes, like filing. If the turn fails, the suggestion is lost.
- A suggestion the learner never uses stays waiting, and its card shows in every chat of the Project until they use it or the tutor revises it. A learner edit to the path also clears it.
