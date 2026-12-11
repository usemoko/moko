# Code editor sends are messages, not attempts

When the tutor invites the learner to write code, the learner writes it in the chat's code editor and sends it. Each send is stored as a **Code version**, numbered per chat, and shown in the message as a file chip. The question is what that send counts as.

A Code version is chat content. Committing the message stores the version in its own `code_versions` table (with an empty `code_notes` table for the tutor's line-anchored notes). It creates no attempt, help event, **Concept tag** or **Scope state** entry, and no Scope-state, Focus, Independence or reuse query reads these tables. It is not **learning evidence** (ADR 0001, 0005).

The model sees each version as `<code_version version="2" language="python" name="two_sum.py">` with every line numbered, so notes can cite lines. From v2 onwards it also sees a unified diff from the previous version it was shown. The version number is reserved when the turn starts and stored only when the turn commits, so a failed turn leaves no version and the next send reuses its number.

## Considered options

- **Treat a code send as a Practice attempt.** It would feed **Independence** and Focus, but there is no problem statement, prepared solution or help record to classify it against, and every exploratory send would become a scored attempt. Rejected: a Practice problem is the deliberate, recorded path, and it stays that way.
- **Keep code only inside the message text.** No new tables, but sent chips couldn't be reopened by version, and notes would have nothing stable to pin to. Rejected.
- **Stored, numbered chat content outside the evidence model (chosen).**

## Consequences

- Sending code is low-stakes: it never changes Independence, Focus recaps or Scope state, and a test holds that line.
- Deleting a chat deletes its versions and notes; moving a chat keeps them, since they belong to the chat, not the Project.
- A version's text is also kept in the message's attachment, so chat history replays it to the model without reading the versions table.
