# The agent files chats by local match, never by seeing other Projects

The tutor can file the chat it is in: move it into an existing **Project** or create a new one. It acts without asking, and the learner sees a notice with Undo. Moving a chat carries its learning record with it: its teaching checks and adaptations are rescoped to the destination, and its attempts already follow the chat.

A turn never shows the model another **Project**'s title, goal, id or content without the learner's consent; that isolation predates this decision and the reuse tests enforce it. So the model doesn't choose among Projects. It calls `file_chat` with a title, a one-sentence goal and a handful of keywords (subject, synonyms, related concepts) describing _this_ chat only. The sidecar scores that against every Project's title, goal, path and stored match keywords on the learner's machine. Each filing adds its keywords to the receiving Project, so a Project's matching vocabulary grows with the chats filed into it. The keywords are hidden from the learner and never sent to the provider. A clear best match receives the chat; otherwise a new Project is created from the model's title and goal. The model's tool result says only "filed", never which Project matched.

## Considered options

- **List Projects in the prompt.** Best matching, but every normal turn would send every Project's title and goal to the provider, which breaks the isolation rule.
- **A `find_project` tool that returns matches.** The returned candidates still carry other Projects into the turn, and it costs an extra round.
- **A learner-visible matching field (a "subject").** Another thing to fill in, and it drifts from the goal. Hidden, model-written keywords get the synonym coverage without that cost; they were added after the first version showed that title and goal alone miss synonyms ("borrow checker" vs "ownership").
- **Local match on title, goal and accumulated keywords (chosen).** No new data reaches the provider. The model expands synonyms from this chat alone, which closes most of the gap; what remains errs toward a duplicate Project, which Undo and "Move to" repair.

## Consequences

- Matching quality is bounded by keyword overlap, softened by the model's keywords. If duplicates become a real problem, the scorer can be replaced by a separate, tool-free model call that sees this chat's title and goal plus Project titles and goals and returns only an id. That sends Project titles to the provider, so it needs a learner setting that is off by default, and it keeps the `file_chat` interface unchanged.
- A new Project created by filing has an empty path and no next step until the learner edits it or a Focus refresh suggests one.
- Undo moves the chat back to where it was and, if filing created the Project, deletes that Project.

## Amendment (2026-12-12): a model confirms the match

Local matching alone misfiled chats. Three generic shared words ("coding", "patterns", "javascript") were enough to put a Strudel music chat into a Coding Interview Preparation Project, and every misfile added its keywords to that Project's vocabulary, making the next misfile likelier.

Filing is now two stages:

1. **Local search narrows the field.** The sidecar ranks Projects by shared words and keeps the 10 closest that share at least one word.
2. **A separate model call decides.** If any candidates remain, a short tool-forced call on the selected account sees the new chat's title and goal, plus each candidate's title, goal and path. It answers with a candidate's number, or null when none fits. Sharing a language or a generic word doesn't count as fitting. Null creates a new Project. If the call fails, filing falls back to the local match. The local match itself now needs two whole keywords in common, not three loose words.

This changes the isolation rule above for filing only. Up to 10 Projects' titles, goals and paths go to the provider, in a call separate from the teaching turn, numbered so no Project id leaves the machine. Chat content, sources and attempts from other Projects never do. The teaching turn itself still sees no other Project.

This is a stopgap. Embedding-based retrieval would replace the word ranking when the cost is justified, and the picker call would stay as the decision step.
