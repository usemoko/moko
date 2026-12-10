# The agent files chats by local match, never by seeing other Projects

The tutor can file the chat it is in: move it into an existing **Project** or create a new one. It acts without asking, and the learner sees a notice with Undo. Moving a chat carries its learning record with it: its teaching checks and adaptations are rescoped to the destination, and its attempts already follow the chat.

A turn never shows the model another **Project**'s title, goal, id or content without the learner's consent; that isolation predates this decision and the reuse tests enforce it. So the model doesn't choose among Projects. It calls `file_chat` with a title and a one-sentence goal describing _this_ chat only. The sidecar scores that against every Project's title and goal on the learner's machine. A clear best match receives the chat; otherwise a new Project is created from the model's title and goal. The model's tool result says only "filed", never which Project matched.

## Considered options

- **List Projects in the prompt.** Best matching, but every normal turn would send every Project's title and goal to the provider, which breaks the isolation rule.
- **A `find_project` tool that returns matches.** The returned candidates still carry other Projects into the turn, and it costs an extra round.
- **A separate matching field (a "subject").** The goal already says what a Project is for in one sentence; a second field would have to be generated and would drift from it.
- **Local match on title and goal (chosen).** No new data reaches the provider and no new field exists. Keyword matching misses synonyms, so it errs toward creating a duplicate Project, which Undo and "Move to" repair.

## Consequences

- Matching quality is bounded by keyword overlap. If duplicates become a real problem, the scorer can be replaced by a separate, tool-free model call that sees this chat's title and goal plus Project titles and goals and returns only an id. That sends Project titles to the provider, so it needs a learner setting that is off by default, and it keeps the `file_chat` interface unchanged.
- A new Project created by filing has an empty path and no next step until the learner edits it or a Focus refresh suggests one.
- Undo moves the chat back to where it was and, if filing created the Project, deletes that Project.
