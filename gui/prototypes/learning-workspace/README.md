# Learning workspace interaction prototype

Review asset for [Validate the three-pane learning workspace interaction](https://github.com/usemoko/moko/issues/43),
part of [First usable desktop learning release](https://github.com/usemoko/moko/issues/38).
**Accepted in live review; decision ticket closed.** Balanced and the extended
diagram/recovery interactions were explicitly confirmed by the developer.
The [resolution comment](https://github.com/usemoko/moko/issues/43#issuecomment-6891168637)
is the canonical interaction contract. This directory remains an isolated review
asset, not production integration.

## Open it

The current session serves the prototype at <http://localhost:4173/?v=1>.
It is local, not a published deployment.

From the repository root, after installing the workspace dependencies:

```sh
pnpm --dir gui/prototypes/learning-workspace install --ignore-workspace --ignore-scripts --frozen-lockfile
pnpm exec vp dev --config gui/prototypes/learning-workspace/vite.config.ts
```

The separate prototype package supplies its Tailwind compiler and Mermaid renderer.
React, the Vite React plugin, Vite+, and the design system resolve from the workspace.
No production route, shared component, root dependency, or root lockfile is changed.
Do not run a second server against this entry at the same time.

## Directions

| Direction     | Interaction axis                                        | Strength                                | Cost                                        |
| ------------- | ------------------------------------------------------- | --------------------------------------- | ------------------------------------------- |
| Balanced      | Three visible, independently resizable panes            | Reading and tutoring stay together      | More layout controls and a narrower article |
| Reading-first | Quiet article with independently collapsible side rails | Most room for long-form reading         | Tutoring starts one action away             |
| Focus modes   | Explicit Reading, Split, and Tutoring presets           | Intentional allocation without dragging | Mode changes instead of fine-grained sizing |

Use the fixed bottom picker, **1–3**, or **← / →**. **R** resets the current
variant. Shortcuts ignore text fields, modifier keys, and open dialogs. Divider
arrow keys resize instead of changing variants. The selected variant persists in
`?v=`; everything else intentionally resets when switching or reloading.

## What to review

- Compare 1440, 1280, and 1024px browser windows. The width selector can constrain
  the stage further; its readout reports the actual stage width, excluding lab
  margins. The accepted Balanced minimum is 1024×720; larger widths remain useful
  review cases. Remembered layout preferences are an accepted product requirement,
  not implemented persistence in this in-memory prototype.
- Balanced starts with a 236px outline and 340px tutor. Its outline initially
  collapses below 1100px of actual workspace width. Both dividers are draggable
  and keyboard accessible through `platform/ui`'s resizable components.
- Reading-first uses a 216px outline, initially collapses it below 1280px, and
  starts with the tutor collapsed. Open either rail independently.
- Focus modes starts in Tutoring: 48px outline rail and 440px tutor. Split requests
  a 320px tutor; Reading collapses it. At narrow widths the outline starts
  collapsed. All modes keep the content pane available.
- Expanded outline constraints are 180–300px; expanded tutor constraints are
  280–520px. Collapsed rails are 48px; article minimum is 340px. Container
  constraints can reduce requested widths. Only Balanced exposes drag handles.
- Navigate selected, locked, completed, and section pages. Locked content is
  readable. Only unlocked Topics receive Progress changes. Completion stays on
  the page; undo re-locks dependents while retaining their saved Progress.
- Try **Choosing a database**: both child Topics must complete before its own
  explicit completion is allowed. Children never auto-complete their parent.
- Toggle **Long article**. Reading, outline, and chat scroll independently.
  Page navigation focuses its heading and starts reading at the top.
- Type a draft, visit another Topic, and return. Collapse and reopen the tutor.
  Switch the simulated model: existing messages keep their attribution.
- Test the lab's loading, failed content, failed Progress save, failed provider,
  starting harness, and disconnected states. Save/reply retries are explicit;
  they are never triggered by reconnection. Stop a reply and retry it.
- Open **Roadmaps** for a small Continue/resume preview, not a full home design.
  Open the learner identity to distinguish GitHub sign-in from provider access.
- Use Tab, Shift+Tab, Enter, Escape, skip links, and divider arrows. Verify the
  production implementation with a screen reader and the actual Linux
  desktop/WebKitGTK; prototype checks are not packaged-app acceptance.

## Accepted review examples: diagrams and conversation recovery

Use **Balanced** and the lab's **State** menu:

1. **Diagram: flowchart** / **Diagram: sequence** render real Mermaid fixtures
   within chat. Each includes a full text equivalent. **Expand diagram** opens
   a shared dialog with keyboard-accessible zoom/reset, a scrollable diagram area,
   and source access. Escape closes it and returns focus to Expand. The fixed
   picker moves to its permitted top position while it would cover the dialog.
2. **Diagram: render failed** keeps the explanation and source visible.
   **Retry diagram** renders the valid fixture on explicit retry. This is an
   injected failure, not a test of malformed-source parsing. **Diagram:
   unsupported type** demonstrates source-only fallback for a timeline.
   Initial release support is flowcharts and sequence diagrams.
3. **Older history summarized**, **Local history save failed**, **Topic content
   changed**, and **Context does not fit** demonstrate visible history/context
   states. Essential-context and local-save failures block sending; recovery
   never automatically replays a question. **Saved · simulated** describes demo
   status, not real disk persistence.
4. Choose **Long-running reply**, send a message, then navigate to another Topic.
   Only one turn can run. The global active-reply strip identifies its Topic and
   offers **Return**, **Stop**, and **Finish demo reply**; completion never puts
   the reply in the newly selected Topic or moves focus there. This fixture
   finishes after sixty seconds if not stopped or completed with the lab action.
5. **History & privacy** in the tutor opens current-Topic and all-local-history
   deletion controls with confirmation. Deleting cancels affected demo timers,
   removes the in-memory history, and leaves Progress/Enrollment unchanged.
   Cancellation retains the history; focus returns to the invoking control.
6. **Roadmaps → Saved conversations → Load balancing (removed Topic)** opens
   retained read-only history with last-known names, attribution, and confirmed
   deletion, but no composer. Delete-all also clears these demo records.

The policies come from the resolved tutor/continuity tickets. This prototype
explores their UI presentation; it does not implement durable storage, account
isolation, context summarization, or provider calls. No fourth pane or
multiple-chat picker is introduced.

## Isolation and simulation boundaries

All product controls, messages, dialogs, feedback, Progress, resizable panels,
and theme/font tokens use `platform/ui/`, exported as `@moko/ui`.
Prototype-only CSS describes layout and article typography. The fixed variant
picker retains the prototype skill's mandated chrome.

This is a throwaway, in-memory interaction surface. There are no API calls,
credentials, authentication, live models, storage, real Progress saves, or
production integration. Resource anchors can open external documentation only
when clicked. Embedded article HTML is static, trusted fixture text; no user
input is inserted as HTML.

Mermaid uses strict mode and static, trusted fixtures with no interactive links
or user-supplied source. Its generated SVG is inserted only for those fixtures.
This is **not** a production untrusted-content security decision. Renderer
isolation/sanitization, resource limits, and ownership still belong to the
capability/trust/responsibility decisions.
The prototype lazily imports the full Mermaid distribution, which produces
large-chunk build warnings. This is not an accepted production bundling or
performance strategy.

Topic-local drafts/conversations, simulated tutor wording, provider choices, and
“next reply” switching illustrate identity and layout. Canonical tutor behavior
and conversation continuity are defined in their decision tickets, not by fixture
wording or memory-only behavior here. Grounding implementation, context/model
compatibility, and credential custody remain with their own tickets.
The harness-starting control demonstrates layout, not the actual 30-second
timeout/restart/process-lifecycle machinery.

Selecting a direction under this planning map records a decision; it does not
authorize promotion into production. Additional handoffs from
[Define effective tutoring behavior and boundaries](https://github.com/usemoko/moko/issues/44#issuecomment-6890334774)
and [Define conversation continuity and history ownership](https://github.com/usemoko/moko/issues/46#issuecomment-6890453663)
are represented in the extended prototype and were confirmed in the final live
review. Remaining production security, compatibility, ownership, and acceptance
work stays with those existing decision tickets.

## Checks

```sh
node --test gui/prototypes/learning-workspace/model.test.mjs
pnpm --filter @moko/gui exec tsc --project prototypes/learning-workspace/tsconfig.json
pnpm exec oxlint --deny-warnings --config gui/prototypes/learning-workspace/.oxlintrc.json gui/prototypes/learning-workspace
pnpm exec oxfmt --check gui/prototypes/learning-workspace
```

The prototype-local lint config keeps correctness, suspicious, and performance
checks, relaxing production module-size/style/pedantic rules for this throwaway
surface. `workspace.tsx` additionally permits effect-driven simulation in
response to the external lab controls and focusable scroll regions. The diagram's
scroll region is likewise focusable; recovery feedback uses the shared Alert
component's status role rather than replacing it with a native output element.

Browser checks performed with Linux Chromium: all three variants at
1024/1280/1440px, no horizontal page overflow, article minimum sizing,
navigation/focus, lock/completion/undo rules, parent completion, topic drafts,
model attribution, collapse/expand, long content, shared-dialog keyboard access,
both Balanced resize methods, every failure/recovery control, mode presets,
reduced motion, URL selection persistence, and a clean browser console.
Automated axe checks found no violations on the nine initial variant/width
combinations. This is not a screen-reader or packaged-WebKitGTK acceptance test.
Extended browser checks also pass at 1024×720 and 1440×720 for actual flowchart and
sequence rendering, expanded/source views, keyboard zoom/reset/scroll access and
focus return, failure retry/unsupported fallback, all new recovery notices,
composer containment, one-active-turn navigation, stop-on-delete,
confirmation/cancel, read-only removed-Topic recovery, delete-all scope, and
unchanged Progress. Automated axe checks on those tested states and dialogs
report no violations.
The isolated Vite+ build, prototype typecheck, scoped lint, and four model tests
also pass. Checks ran on the session's Node 24; the repository requires Node 26
for its supported development environment.

Session-local browser harness:
`/tmp/opencode/moko-workspace-tools/verify.mjs`.
Extended session-local harness:
`/tmp/opencode/moko-workspace-tools/verify-extension.mjs`.
Session-local screenshots:
`/tmp/opencode/moko-workspace-v{1,2,3}-{1024,1280,1440}.png`.
