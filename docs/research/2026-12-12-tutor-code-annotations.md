# Tutor annotations on learner code: what the ideal interface looks like

Status: research, 2026-12-12. Input for the code editor panel (decided: it opens in the chat's right-hand panel in place of the Teaching panel, the learner sends code to the chat as a file-chip attachment, an ordinary message and **not** a Practice attempt or learning evidence, and the tutor can open the editor itself). Answers the maintainer's follow-up: "let the agent add comments / references to code to point out what could've been done better, or if there's a mistake give hints." Changes no code.

Legend: ✅ = verified against the primary source this session. 🔎 = cited from a search snippet, secondary page or memory and **not** read in the primary source this session. Confirm before quoting it in an ADR. ❌ = looked for and not found in the source.

## TL;DR

**Annotations are short, line-anchored notes the tutor pins to the version of the code the learner sent. Each one shows where and what kind of issue first and opens to the why on request. Never more than three per send, and never a written-out fix.**

- **Point at the line, always.** Error flagging ("location of mistakes ... without giving correct answer") is a distinct, cheap feedback type ✅ [L1], and learners in the largest deployed LLM study preferred it: "now I can see where to fix the code" ✅ [E6].
- **Say what kind of thing it is, in four kinds, not severities:** `mistake`, `improve`, `question`, `good` (at most one `good`). Exercism's analyzer uses this shape (essential / actionable / informative / celebratory) ✅ [E8]; IDE-style four-level severities ✅ [P3][P4] describe compilers, not teaching.
- **Two layers, no third.** Layer 1 is visible: the line, the kind and a one-line nudge or question at the policy's `hint_start` level. Layer 2 opens on click: the why. **No "show the fix" layer.** Shute says to avoid progressive hints that "always terminate with the correct answer" ✅ [L1]. A fix comes only from chat when the learner asks for it, which the constitution's "just explain" rule already allows (`packages/learning/src/tutor-constitution.ts:18`).
- **Cap at three per send**, most important first. Exercism tells mentors to give "the most important one to three pieces of feedback" per iteration ✅ [E7], and Shute says to give feedback "in manageable units" ✅ [L1].
- **Anchor to the sent version and follow edits.** Markers move with the learner's edits (CodeMirror maps diagnostics through changes ✅ [P5]). If the learner edits inside an annotated range, the note dims to "edited since", like GitHub outdating a comment only when "the exact line ... that anchors the comment" changes 🔎 [P2]. The note is not deleted. On resend, the old notes freeze with the old version.
- **Hedge against wrong notes.** LLMs flag false issues often (40% for GPT-3.5) and give solutions "even when ... prompted not to" ✅ [L6]. So the sidecar validates anchors, caps count and length and rejects fenced code, and a `question` kind lets the tutor say "are you sure this line does X?" when it isn't sure. An educator in the CodeAid study asked for exactly this ✅ [E6].
- **Use CodeMirror 6** for the editor. Its lint API already has gutter markers, four severities, per-diagnostic CSS classes, actions and position mapping ✅ [P5].

## Today in moko

- **The tools and the tutor's rules.**
  - The tutor's code-adjacent help today is `offer_hint`, `record_clarification` and `mark_solution_seen`. They exist only in `help` mode and only for an unfinished Practice problem (`packages/agent/src/routes/chat/learning-tools.ts:280-307`, `:536-561`).
  - Hint text stays hidden until the learner accepts it ("The learner sees the text only after accepting in Focus — never write the hint in chat prose", `learning-tools.ts:286`). The offer is a warning `Alert` that says "Taking it marks this attempt as assisted" (`gui/src/components/chat/hint-offer.tsx:17-21`). It renders in the chat footer (`gui/src/components/chat/chat-footer.tsx:76`).
  - The `hint_start` dial decides how strong a hint starts. It has three levels, `worked_step`, `method` and `nudge` (`packages/agent-contract/src/teaching-dials.ts:6`), and its default is `method` (`packages/learning/src/policy-renderer.ts:22-27`). `nudge` is worded as "point to what to look at or reconsider without naming the method" (`policy-renderer.ts:81-88`).
  - Constitution hard rules apply. The tutor must not reveal "unaccepted hint text" (`tutor-constitution.ts:11`). It must keep feedback "on the work, never on the learner" (`:17`) and honour "just explain", "skip" and "I don't know" (`:18`). Graded hints before the answer is a waivable principle (`:22`).
- **Glossary terms.**
  - A **Hint** is help with a **Practice problem**, and taking one makes the attempt Assisted (`docs/learning/GLOSSARY.md:86-87`).
  - **Learning evidence** is grounded in a submitted response (`GLOSSARY.md:92-93`).
  - The editor send is neither of these (decided). **So editor annotations must not be called hints.** A new term is needed (decision 1).
- **ADRs.**
  - ADR 0001 keeps unaccepted hint text out of SSE and the client (`packages/learning/docs/adr/0001-project-only-approved-learning-evidence.md:7`).
  - ADR 0010 lets a failed hidden test yield a hint "as long as the hint doesn't reveal the test's inputs or expected output" (`0010-test-runs-cap-model-verdict.md:10`).
  - ADR 0013 makes reading code a check, never an attempt (`0013-prediction-checks-are-checks-settled-by-running.md:5`).
  - ADR 0014 says hints work in every Problem format (`0014-problem-format-fades-by-rule-per-concept-tag.md:17`).
- **No editor library.**
  - Practice answers use a plain `Textarea` (`gui/src/components/practice/response-form.tsx:3`, `:63`).
  - Read-only highlighting is shiki with the JS regex engine (`platform/ui/src/lib/highlighter.tsx:1-3`).
  - `@moko/ui` has `attachment`, `code-block`, `collapsible`, `hover-card`, `popover`, `badge` and `marker` primitives (`platform/ui/src/components/`).
- **DESIGN.md rules that apply.**
  - Use `@moko/ui` primitives (`DESIGN.md:5`).
  - Build chips from `Badge variant="outline"` (`:8`).
  - Use semantic color tokens only (`:14`).
  - Animate through `gui/src/lib/motion.tsx` (`:39`).
  - Use the six-step type scale (`:56`).

## How products anchor feedback to code

| Product | Anchor | Kinds / severity | Fix offered? | What happens on edit |
| --- | --- | --- | --- | --- |
| GitHub PR review | Line or Shift-click range; file-level too ✅ [P1] | none (human prose) | "Suggested changes" the author applies; batch into one commit ✅ [P1][P1b] | Conversation goes "outdated" when the anchoring line changes 🔎 [P2]; filter by unresolved/resolved/outdated ✅ [P1] |
| GitLab suggestions | Commented line plus `-N+M` offsets, up to 200 lines ✅ [P2b] | none | Apply singly or in a batch; thread resolves on apply ✅ [P2b] | ❌ not documented [P2b] |
| LSP / VS Code | `range` ✅ [P3] | Error / Warning / Information / Hint, plus tags Unnecessary / Deprecated ✅ [P3] | Code actions linked to `diagnostics`, `isPreferred`, `disabled` ✅ [P3]; "a light bulb appears next to the error or warning" ✅ [P3b] | Provider re-reports "minimally ... on every save" ✅ [P3b] |
| CodeLens | interspersed above a line ✅ [P3b] | – | bound to a command ✅ [P3b] | – |
| Monaco | `startLineNumber`… `endColumn`, `modelVersionId` ✅ [P4] | Hint=1, Info=2, Warning=4, Error=8 ✅ [P4] | glyph-margin decorations with `hoverMessage` ✅ [P4] | `modelVersionId` ties a marker to a model version ✅ [P4] |
| CodeMirror 6 lint | `from`/`to` ✅ [P5] | `"hint" \| "info" \| "warning" \| "error"`, `markClass` ✅ [P5] | `actions[]`; `apply` gets "the diagnostic's _current_ position, which may have changed since the creation of the diagnostic, due to editing" ✅ [P5] | `diagnostics.map(tr.changes)` on every doc change; gutter and tooltip also mapped ✅ [P5] |
| Copilot code review | line comments labelled High / Medium / Low; inline in editors and in the Problems tab ✅ [P6] | 3 levels ✅ [P6] | suggested changes "with a couple of clicks"; "Fix with Copilot" ✅ [P6] | does not re-review on push unless configured; may repeat dismissed comments ✅ [P6] |
| Exercism analyzer | whole solution; `params` can carry variable names ✅ [E8] | essential (soft-blocks), actionable, informative, celebratory ✅ [E8] | no | per iteration ✅ [E8] |
| Exercism mentors | prose citing "Lines 10-14" ✅ [E7] | – | "Simply giving a student the correct answer is neither useful nor helpful" ✅ [E7] | 1–3 points per iteration ✅ [E7] |
| CS50 | "Explain Highlighted Code": the student highlights lines; style50 shows a side-by-side diff plus an "Explain Changes" button ✅ [E1] | – | style only (formatting diffs) ✅ [E1] | – |
| CodeAid (CHI '24) | red-highlighted lines labelled changed / removed / added, explanation on hover ✅ [E6] | 3 edit labels ✅ [E6] | **never shows the fixed code**; it generates the fix server-side only to place the annotations ✅ [E6] | re-run on demand ✅ [E6] |
| Gradescope | graders click code to attach a comment; Markdown supported 🔎 [E3] | rubric items 🔎 [E3] | – | per submission 🔎 [E3] |
| Khanmigo | "can now read your code directly for immediate review and feedback"; "never gives you the answer" 🔎 [E4] | – | – | – |
| GitHub Classroom feedback PRs | – | – | – | **Product closed** "As of August 28, 2026" ✅ [E5] |
| Cursor Bugbot | – | – | – | ❌ `docs.cursor.com/bugbot` redirected to an unrelated host during this session; not cited |

Takeaways for Moko:

1. Every surface pairs a **gutter or inline mark** with a **hover or expand** for the detail. The learner sees where before reading what.
2. The "apply fix" affordance (GitHub/GitLab/Copilot) is the one part an educational tool must drop. CodeAid computes the fix only to place annotations and never shows it ✅ [E6]. The CS50 duck enforces "guiding students, rather than providing direct solutions" ✅ [E1].
3. Educational tools use **kinds** (Exercism's four, CodeAid's three edit labels), not compiler severities.
4. Anchors must survive edits. CodeMirror and Monaco both support this natively ✅ [P4][P5].

## What the learning-science literature says

**Should the tutor point at the exact line?** Yes, by default.

- Shute's Table 1 lists "Error flagging ... highlights errors in a solution, without giving correct answer" as its own feedback type. "Informative tutoring" (verification + error flagging + strategic hints, "correct answer is not usually provided") is the most elaborated type ✅ [L1].
- CodeAid moved from bullet suggestions to highlighted lines, and students preferred it ✅ [E6].
- Caveat: a wrong highlight misleads. One CodeAid educator suggested highlighting "potentially incorrect lines" and asking "Are you sure this line is doing [X]?" ✅ [E6]. Hellas et al. found GPT-3.5 false positives in 40% of cases and all issues found only 57% of the time ✅ [L6]. So the interface needs an uncertain kind (`question`).

**Say what's wrong, or only hint?** Depends on the learner. Moko already has the dial for this.

- Shute: novices "need support and explicit guidance ... hints may not be as helpful as more explicit, directive feedback". Higher-achieving learners benefit from "hints, cues, and prompts" ✅ [L1] (Table 5).
- This maps onto `hint_start` (`worked_step` / `method` / `nudge`, `policy-renderer.ts:81-88`). Layer 1 text should follow the dial, not a fixed hint-only rule.
- Explanation matters. Next-step code hints with textual explanations "significantly improved immediate programming performance". They improved a later unassisted task only when combined with **self-explanation prompts** ✅ [L4]. Explained hints were rated more relevant and interpretable ✅ [L4b]. So layer 2 (the why) should exist, and a `question` note is a natural self-explanation prompt.
- Enhanced error messages are a cautionary tale. Becker (2016) found enhanced compiler messages reduced errors 🔎 [L8]. Denny et al. (2014) found no effect 🔎 [L9]. Santos & Becker (2024) found GPT-4 explanations beat stock messages on time-to-fix in "only 1 of the 6 tasks", and expert handwritten ones did best ✅ [L10]. Wording quality decides whether annotations help. Short and specific beats long.

**How many at once?** A few, staged.

- "Present elaborated feedback in manageable units ... Presenting too much information may not only result in superficial learning but may also invoke cognitive overload". Also "Keep feedback as simple as possible but no simpler" ✅ [L1] (Table 2).
- Exercism: "the most important one to three pieces of feedback on any iteration", with more on the next iteration ✅ [E7]. The resend loop is exactly that iteration.

**Severity tiers?** Kinds, not a four-level severity.

- The feedback literature classifies by *what the feedback does* (verification, error flagging, hints, misconceptions) ✅ [L1], not how bad the error is.
- Exercism's comment types are a working product version ✅ [E8].
- Praise: "Use 'praise' sparingly, if at all", because it "directs the learner's attention to 'self'" ✅ [L1] (Table 3). Hattie & Timperley locate effective feedback at task/process/self-regulation levels and the least effective at the self level (✅ in `docs/research/2026-12-10-test-vs-model-feedback.md` [7]; not re-fetched). So a `good` note must name the technique ("the dict lookup makes this one pass"), never the learner, and appear at most once.

**Withholding fixes?** Yes in the panel. Available in chat on request.

- "Avoid using progressive hints that always terminate with the correct answer ... hints ... can also be abused" ✅ [L1] (Table 3, citing Aleven & Koedinger 2000).
- The help-seeking literature reviews how help design and learner factors interact and links effective help-seeking to better learning 🔎 [L2] (abstract read via a secondary listing only).
- Hint quality early on predicts later hint use and possible help abuse ✅ [L3] (abstract on the authors' lab page). The first notes a learner sees need to be good, so a precision cap (validate, hedge with `question`) matters more than coverage.
- CodeAid's authors suggest revealing code only "as a last resort" after a learning activity ✅ [E6]. The CS50 duck still emitted code blocks up to a quarter of the time despite instructions 🔎 [E2], and LLMs give solutions "even when ... prompted not to" ✅ [L6]. **Withholding needs a sidecar check, not just a prompt.**
- Constitution: the learner can always say "just explain" (`tutor-constitution.ts:18`). A fix arrives in chat prose like any explanation.

**Timing?** Only on send.

- "Do not interrupt learner with feedback if the learner is actively engaged" ✅ [L1] (Table 3).
- Immediate feedback suits difficult new tasks, and delayed feedback suits simple tasks and transfer ✅ [L1] (Table 4).
- Annotating on send (the learner's own "I'm done for now") respects both. No live annotations while typing.

## Proposed interface

### 1. In the editor panel

```
┌ two_sum.py ───────────────────────── Python ▾ ─ ⟲ v2 ─ ✕ ┐
│   1  def two_sum(nums, target):                          │
│   2      seen = {}                                       │
│ ● 3      for i in range(len(nums)):              ①       │  ● mistake   (destructive-ish token)
│   4          need = target - nums[i]                     │
│ ◆ 5          if need in seen.values():           ②       │  ◆ improve   (muted/primary token)
│   6              return [seen[need], i]                  │
│   7          seen[nums[i]] = i                           │
│ ? 8      return []                               ③       │  ? question  (muted)
├──────────────────────────────────────────────────────────┤
│ Notes on v2 · 3                                    ⌃     │
│ ② Line 5 · could be better                               │
│   `need in seen.values()` scans every stored value.      │
│   What does `in` check on a dict by default?             │
│   [ Why ▾ ]                                   [ Done ]   │
└──────────────────────────────────────────────────────────┘
                              [ Send to chat ]
```

- **Gutter marker plus a thin range underline.** Use a CodeMirror `lintGutter` and `markClass` per kind ✅ [P5], with icon *and* shape per kind (●, ◆, ?, ✓) so colour isn't the only signal. Colours come from semantic tokens only (`DESIGN.md:14`). Each note gets a number badge at the line end, like CodeLens's inline context ✅ [P3b].
- **Notes strip under the editor, collapsed to one line ("Notes on v2 · 3"), with one note expanded at a time.** Clicking a gutter marker or number opens that note and scrolls to it. The strip lists notes in the tutor's priority order, not line order, because the first one is the one to read.
- **Layer 1 (visible):** kind label, line ref and a **one-line** nudge or question at the policy's `hint_start` level.
- **Layer 2 (`Why ▾`):** a 1–3 sentence explanation. It may name the concept and link to a docs reference (LSP's `codeDescription.href` precedent ✅ [P3]). It never contains replacement code.
- **No "Apply" or "Show fix" button.** In its place, a ghost `Ask in chat` action pre-fills the composer with a reference chip to this note ("About note ② on line 5") and lets the learner type "just show me". The tutor can then answer in prose, honouring "just explain".
- **`Done` dismisses** a note (GitHub's "resolve conversation" ✅ [P1]). Dismissal is local UI state, sent with the next send as `dismissed: [ids]` so the tutor doesn't repeat itself. Copilot does repeat resolved comments ✅ [P6], and a tutor shouldn't.

### 2. In the chat reply

```
Moko
  Two things in v2 worth a look. Your loop on line 3 indexes
  manually [①], and line 5 is the one that decides whether this
  is O(n) or O(n²) [②]. I left a question on line 8 too [③].
  ┌───────────────────────────────┐
  │ ⌘ two_sum.py · v2 · 3 notes   │   ← chip; opens panel at v2
  └───────────────────────────────┘
```

- The chat text references notes as `Badge variant="outline"` chips ([①]) (`DESIGN.md:8`). Hover flashes the line in the panel. Click opens the panel and expands that note.
- The reply ends with a **version chip** that reopens the panel *at that version*, read-only if it's not the latest. This keeps old feedback readable after the learner has rewritten the code. The chip uses the existing `attachment` primitive.
- The chat prose does **not** repeat the note bodies. It says why these notes and in what order, which is the "reduce uncertainty between performance and goals" job ✅ [L1].

### 3. Editing annotated code (staleness)

```
 v2 sent ──► notes ①②③ anchored to v2 text
   │ learner edits line 5
   ▼
 ② marker follows the line (mapped); note shows "edited since v2" and dims
 ① ③ untouched lines → unchanged
   │ learner clicks Send (v3)
   ▼
 v2 notes freeze (visible via the v2 chip); panel clears notes;
 tutor receives v3 + unified diff v2→v3 + {dismissed, edited} ids
   ▼
 tutor annotates v3 (≤3), may say "② looks fixed" in prose
```

- Map positions through every edit (`diagnostics.map(tr.changes)` ✅ [P5]).
- Mark a note stale only when the text *inside its range* changes. This is GitHub's precision-outdating rule 🔎 [P2]. Dim it and keep it. Deleting it would hide what the learner was reacting to.
- On resend, the tutor gets the diff and the ids of notes the learner edited under or dismissed. **The tutor never claims a note is "fixed" from the diff alone.** It can say the line changed and ask. This follows the hard rule "ground claims in their attempts and answers" (`tutor-constitution.ts:13`) and the fact that these sends aren't evidence.

### 4. Tool contract

```ts
// New tool, available in `normal` mode only when the learner's latest message
// carries an editor snapshot (or after open_code_editor this turn).
annotate_code({
  snapshotId: string,              // the sent version; sidecar rejects others
  notes: Array<{                   // 1–3, priority order
    kind: 'mistake' | 'improve' | 'question' | 'good',   // ≤1 'good'
    from: { line: number, col?: number },
    to?:  { line: number, col?: number },  // default: end of from.line
    anchorText: string,            // exact text of from.line, for validation
    nudge: string,                 // ≤140 chars, layer 1, no code fences
    why?: string,                  // ≤400 chars, layer 2, no code fences
    ref?: { label: string, url: string }  // optional docs link
  }>
})
```

Sidecar validation follows the ADR 0001 pattern: "the learning tool validates inside execution and returns fixed errors" (`0001-…md:9`).

- Check that `snapshotId` exists and belongs to this chat.
- Check that lines are in range and that `anchorText` matches `from.line` after trimming. On a mismatch, give the model one retry, as ADR 0013 does for snippets (`0013-…md:9`).
- Enforce the count and length caps.
- Reject fenced code, and inline code longer than about 40 characters, in `nudge` or `why`. This stops a note from smuggling the fix ([L6], [E2]).
- Enforce `good` at most once.

The tool returns `Annotated N notes on v2.`, and the reply's prose then references them as `[①]`. A small renderer rule turns `[①]` into the chip.

Not in the contract, on purpose:

- **No severity number** (kinds cover it).
- **No `fix`/`suggestion` field.** If the field exists, the model will fill it and the UI will be asked to show it.
- **No hidden-until-accepted text.** Both layers go to the client. Unlike Practice hints, nothing here changes Independence, so there's no reason for an accept step that ADR 0001 would then have to protect.

## Maintainer decisions

1. **What are these called?**
   - Options: "hints" / "comments" / "notes".
   - **Recommend "Code notes"** (UI copy "Notes on v2").
   - "Hint" is a glossary term that changes attempt classification (`GLOSSARY.md:86-87`), and "comment" collides with code comments. Add `Code note` to `docs/learning/GLOSSARY.md` with *Avoid: hint, review comment*.
2. **Kinds.**
   - Options: (a) four kinds `mistake` / `improve` / `question` / `good`; (b) LSP-style four severities; (c) none.
   - **Recommend (a)**, with `good` capped at one and required to name a technique.
   - Grounds: Exercism's types ✅ [E8], Shute on praise ✅ [L1], and the CodeAid educator's "are you sure" ✅ [E6].
3. **Cap per send.**
   - Options: 3 / 5 / unlimited.
   - **Recommend 3, enforced by the sidecar** ([E7], [L1]).
   - The tutor can mention in prose that it held back smaller points, and the learner can ask for them.
4. **Reveal depth.**
   - Options: (a) nudge + why, fix only via chat; (b) nudge + why + click-to-reveal fix; (c) everything visible.
   - **Recommend (a).**
   - Shute warns against ladders that end in the answer ✅ [L1]. "Just explain" is still honoured through chat (`tutor-constitution.ts:18`).
5. **Does `hint_start` set the nudge's directness?**
   - **Recommend yes.** Use the same dial and render the same level text into the `annotate_code` prompt (`policy-renderer.ts:81-88`). No new dial. Shute's novice/expert split ✅ [L1] is what the dial already encodes.
6. **Staleness.**
   - Options: (a) map, dim on edit, freeze on resend; (b) clear all notes on first keystroke; (c) keep notes pinned to line numbers.
   - **Recommend (a)** ([P5], 🔎 [P2]).
   - (b) throws away feedback mid-revision. (c) lands notes on the wrong lines after an insert.
7. **Editor library.**
   - Options: CodeMirror 6 / Monaco / textarea + shiki overlay.
   - **Recommend CodeMirror 6.** Its lint module covers gutter, severity classes, actions and change mapping out of the box ✅ [P5].
   - Monaco also has markers and versioned positions ✅ [P4]. The claim that it is heavier to bundle in a Tauri webview is not measured here 🔎.
   - A textarea can't host gutter markers.
8. **Editor sends during an active Practice problem.**
   - Options: (a) disable `annotate_code` while a Practice problem is unfinished; (b) allow it, which turns notes into unrecorded hints.
   - **Recommend (a).** During practice, help must go through `offer_hint` so Independence stays honest (`GLOSSARY.md:86-87`, `learning-tools.ts:280-307`).
   - The panel can say "Notes are off while a practice problem is open. Ask for a hint instead."
9. **Can the tutor annotate unprompted** (after `open_code_editor` with starter code)?
   - **Recommend only on a learner send.** Interrupting active work is on Shute's avoid list ✅ [L1].
10. **Do notes ever become learning evidence?**
    - **Recommend no** (decided for sends, and notes inherit it). Store them for chat history only, outside Scope state (ADR 0005).

## Open questions

- Should `question` notes accept an inline answer (a self-explanation prompt, [L4]) that goes back with the next send? This would be cheap to add and is the one feature the hints literature most directly supports.
- Should notes on code the learner pasted from elsewhere be framed differently? The constitution says feedback is on the work either way.
- Multi-file sends: CodeAid users struggled with "interactions between multiple files" ✅ [E6]. Leave v1 single-file.

## Sources

Product and platform docs

- [P1] GitHub Docs, "Commenting on a pull request" ✅ https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/commenting-on-a-pull-request
- [P1b] GitHub Docs, "Incorporating feedback in your pull request" ✅ https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/incorporating-feedback-in-your-pull-request
- [P2] GitHub Changelog, "Precision review comment outdating" (2018-09-24) 🔎 search snippet only https://github.blog/changelog/2018-09-24-precision-review-comment-outdating/
- [P2b] GitLab Docs, "Suggest changes" ✅ https://docs.gitlab.com/user/project/merge_requests/reviews/suggestions/
- [P3] Language Server Protocol 3.17, `Diagnostic`, `DiagnosticSeverity`, `DiagnosticTag`, `CodeAction` ✅ https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/ (`CodeLens` section not reached ❌)
- [P3b] VS Code API, "Programmatic Language Features" (diagnostics, code actions light bulb, CodeLens, hovers) ✅ https://code.visualstudio.com/api/language-extensions/programmatic-language-features
- [P4] Monaco Editor 0.52.0 `editor.api.d.ts` (`IMarkerData`, `MarkerSeverity`, `setModelMarkers`, `glyphMarginClassName`, `hoverMessage`) ✅ https://unpkg.com/monaco-editor@0.52.0/esm/vs/editor/editor.api.d.ts
- [P5] CodeMirror `@codemirror/lint` source (`Diagnostic`, `Action`, `LintConfig`, `lintGutter`, `setDiagnostics`, mapping) ✅ https://raw.githubusercontent.com/codemirror/lint/main/src/lint.ts
- [P6] GitHub Docs, "Using GitHub Copilot code review" ✅ https://docs.github.com/en/copilot/how-tos/use-copilot-agents/request-a-code-review/use-code-review ; concept page ✅ https://docs.github.com/en/copilot/concepts/agents/code-review

Educational tools

- [E1] Liu, R., Zenke, C., Liu, C., Holmes, A., Thornton, P., & Malan, D. J. (2024). Teaching CS50 with AI. _SIGCSE 2024_, 750–756. doi:10.1145/3626252.3630938 ✅ https://cs.harvard.edu/malan/publications/V1fp0567-liu.pdf (§3, §3.1–3.3, §5.2)
- [E2] Harvard Gazette (2026-09), "Taming the duck, for starters" (duck emits code "up to a quarter of the time") 🔎 search snippet only https://news.harvard.edu/gazette/story/2026/09/taming-the-duck-for-starters/
- [E3] Gradescope programming-assignment manual grading with line comments 🔎 (official guide returned 403; claims from search snippets of https://guides.gradescope.com/hc/en-us/articles/22066635961357 and university help pages)
- [E4] Khan Academy blog / khanmigo.ai learner page 🔎 search snippets only https://khanmigo.ai/learners
- [E5] GitHub Docs, "Leave feedback with pull requests" (now: Classroom closed as of 2026-08-28) ✅ https://docs.github.com/en/education/manage-coursework-with-github-classroom/teach-with-github-classroom/leave-feedback-with-pull-requests
- [E6] Kazemitabaar, M., Ye, R., Wang, X., Henley, A. Z., Denny, P., Craig, M., & Grossman, T. (2024). CodeAid: Evaluating a Classroom Deployment of an LLM-based Programming Assistant that Balances Student and Educator Needs. _CHI '24_. doi:10.1145/3613904.3642773 ✅ https://arxiv.org/abs/2401.11314 (§3.1.4, §5.1.5, §6.2.5, §7.1.3, design implications)
- [E7] Exercism, "How to give great feedback" ✅ https://exercism.org/docs/mentoring/how-to-give-great-feedback
- [E8] Exercism, Analyzer interface (comment types) ✅ https://exercism.org/docs/building/tooling/analyzers/interface
- [E9] Liffiton, M., Sheese, B., Savelka, J., & Denny, P. (2023). CodeHelp: Using LLMs with Guardrails for Scalable Support in Programming Classes. arXiv:2308.06921 ✅ (abstract). Venue (Koli Calling '23) 🔎. Not used for a design claim beyond "guardrails that avoid revealing solutions are well-received".

Learning science

- [L1] Shute, V. J. (2008). Focus on Formative Feedback. _Review of Educational Research_, 78(1), 153–189. doi:10.3102/0034654307313795 ✅ Tables 1–5 read in full https://myweb.fsu.edu/vshute/pdf/shute%202008_b.pdf
- [L2] Aleven, V., Stahl, E., Schworm, S., Fischer, F., & Wallace, R. (2003). Help Seeking and Help Design in Interactive Learning Environments. _RER_, 73(3), 277–320. doi:10.3102/00346543073003277 🔎 abstract via secondary listing; publisher page returned 403
- [L3] Price, T. W., Zhi, R., & Barnes, T. (2017). Hint Generation Under Uncertainty: The Effect of Hint Quality on Help-Seeking Behavior. _AIED 2017_, LNCS 10331, 311–322 ✅ abstract on the authors' lab page https://isnap.csc.ncsu.edu/home/public/publication/price-2017-aied (via search result; lab page not opened directly 🔎)
- [L4] Marwan, S., Williams, J. J., & Price, T. W. (2019). An Evaluation of the Impact of Automated Programming Hints on Performance and Learning. _ICER '19_ ✅ https://isnap.csc.ncsu.edu/home/public/publication/marwan-2019-icer
- [L4b] Marwan, S., Lytle, N., Williams, J. J., & Price, T. W. (2019). The Impact of Adding Textual Explanations to Next-step Hints in a Novice Programming Environment. _ITiCSE '19_, 520–526 🔎 search snippet https://isnap.csc.ncsu.edu/home/public/publication/marwan-2019-i-ti-cse
- [L5] Marwan, S., Gao, G., Fisk, S., Price, T. W., & Barnes, T. (2020). Adaptive Immediate Feedback Can Improve Novice Programming Engagement and Intention to Persist in Computer Science. _ICER '20_ ✅ https://isnap.csc.ncsu.edu/home/public/publication/marwan-2020-icer (background only)
- [L6] Hellas, A., Leinonen, J., Sarsa, S., Koutcheme, C., Kujanpää, L., & Sorva, J. (2023). Exploring the Responses of Large Language Models to Beginner Programmers' Help Requests. _ICER '23_ ✅ https://arxiv.org/abs/2306.05715
- [L7] Hattie, J., & Timperley, H. (2007). The Power of Feedback. _RER_, 77(1), 81–112. doi:10.3102/003465430298487. Verified in `docs/research/2026-12-10-test-vs-model-feedback.md`, not re-fetched this session.
- [L8] Becker, B. A. (2016). Effective compiler error message enhancement for novice programming students. _Computer Science Education_, 26(2–3), 148–175 🔎 abstract via search snippets https://core.ac.uk/works/78318990
- [L9] Denny, P., Luxton-Reilly, A., & Carpenter, D. (2014). Enhancing syntax error messages appears ineffectual. _ITiCSE '14_. doi:10.1145/2591708.2591748 🔎 metadata only; the null result is as characterised by later papers
- [L10] Santos, E. A., & Becker, B. A. (2024). Not the Silver Bullet: LLM-enhanced Programming Error Messages are Ineffective in Practice. _UKICER '24_ ✅ https://arxiv.org/abs/2409.18661

Repo

- `packages/learning/src/tutor-constitution.ts:11-23`; `packages/agent/src/routes/chat/learning-tools.ts:280-307, 536-561`; `gui/src/components/chat/hint-offer.tsx:13-39`; `gui/src/components/chat/chat-footer.tsx:76`; `packages/learning/src/policy-renderer.ts:22-27, 81-88`; `packages/agent-contract/src/teaching-dials.ts:6`; `docs/learning/GLOSSARY.md:86-93`; ADRs `0001:7,9`, `0005`, `0010:10`, `0013:5,9`, `0014:17`; `gui/src/components/practice/response-form.tsx:3,63`; `platform/ui/src/lib/highlighter.tsx:1-3`; `DESIGN.md:5,8,14,39,56` ✅
