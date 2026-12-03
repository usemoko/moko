# Moko desktop

Run `vpr dev` from the repository root to build the agent and start the desktop
app. The shell starts and owns the agent process.

Run `pnpm build:gui` on the target platform to stage the Node runtime and
production agent dependencies and build the desktop bundle. Cross-target builds
are not supported. The build downloads the official Node distribution and
verifies it against the Node release checksum.

On first launch, choose a provider and a sign-in method. The active prompt stays
under the provider’s name while you search the list. Cancel to switch providers.
If the provider list fails to load, select Retry.

Use the sidebar to start a Standalone chat or create a Project. Review the
draft goal, path, and next step before creating a Project. Use its folder
menu to edit the plan, open Sources, or delete the Project and its chats.
Sources accepts pasted text, selected `.txt`, Markdown, and PDF files, and
public web page URLs. PDF text and scanned-page OCR stay on-device; review
partial extraction before adding it. Web pages are stored copies refreshed only
on demand. You can open, rename, replace, or remove a source without changing
past chats. Project chats can send relevant excerpts to an eligible provider
account after you confirm the first grounded turn to that account, or use
clearly labelled general help without excerpts.

In a Standalone chat, ask for a fresh problem or open Focus to start one.
Focus shows a dated recap and an optional next step when you return, and keeps
the stored recap available if a refresh fails. Use Get help to ask in chat
without losing your response draft. Clarifications keep a submission
independent; accepting a hint makes it assisted. If chat gives away the
solution, mark it as seen and try a fresh problem. Skipping practice stops
suggestions until you ask again. You can also leave and resume, or submit to
unlock the prepared solution and get feedback in chat.

Project Focus gathers evidence from all chats in the Project, including
Standalone chats you move into it. Inspect a claim to see the submitted
answer, help, feedback, and subsequent corrections, or discuss the claim in
chat. Corrections are appended rather than replacing the original feedback.
Project Focus can resume unfinished practice in its original chat.

During source-backed practice, Moko withholds passages that contain the
prepared solution. Submit or reveal the solution to see it locally; sending
source-backed feedback still requires an eligible, confirmed account.

Project Focus can also use relevant submitted attempts from other Projects
after you approve sending them to the selected account. This permission is
separate from approval to send source excerpts. Reused attempts show their
origin and whether they are groundwork or direct evidence for the current
goal. Deleting an originating Project or chat removes its attempts from
future reuse and clears dependent recaps.

The local sidecar saves Projects, chats, practice, and grounding confirmations
across restarts, separately from provider credentials. Connect a provider
account and select a model for teaching, practice feedback, and drafting
Project plans. Switching accounts or models keeps an unfinished problem, its
help history, and your response draft intact.

## Development checks

From the repository root, run `pnpm ready` for formatting, linting, filename and
comment validation, workspace type checks, tests, and builds. Run
`pnpm vp run -r check-types` for type checks alone.

The pre-commit hook checks staged formatting and linting, plus TypeScript
filenames and the JS/TS comment baseline across the repository. Run
`pnpm lint:comments` to check the baseline or `pnpm lint:comments --prune` after
deleting comments. Pruning can only remove exact, per-file allowances; it cannot
add entries for new or edited comments. Use `/delete-comment` to audit and remove
existing prose without losing decisions or tool directives.
