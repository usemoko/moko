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
