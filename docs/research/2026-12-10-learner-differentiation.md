# Making Moko more learner-shaped, and how it differs from coding-agent harnesses

**Date:** 2026-12-10
**Question:** How can Moko be made more suited to learners (especially people learning to code with an AI agent), how does it differ from existing coding-agent harnesses and AI learning modes, and what can it build that others don't?
**Method:** Static reading of this repo at `63b413f` (glossaries, ADRs, `packages/learning`, `packages/agent`, `gui/src`) plus official competitor docs and peer-reviewed papers. Planning only; no code changed.
**Verification legend:** ✅ fetched and read (papers: metadata confirmed via Crossref and abstract read via OpenAlex on 2026-12-10) · 🔎 cited from the official page/DOI but not re-fetched this session (verify before quoting externally) · 💭 inference.

---

## TL;DR

- **Moko today is not a coding agent.** It is a desktop tutor (Tauri shell + localhost Node sidecar on the pi agent runtime) for "self-directed adults" (`packages/learning/src/tutor-constitution.ts`). Its model can only call _learning_ tools — check questions, practice problems, feedback, hints, clarifications, reveals, corrections, Focus revisions (`packages/agent/src/routes/chat/learning-tools.ts:136-450`, `toolsForMode` at `:510`). It cannot read a repo, edit files or run code.
- **Its moat is enforced pedagogy and honest evidence**, not prompts: hidden Prepared solutions kept out of model requests, Independent vs Assisted attempts, append-only Corrections, a two-tier Tutor constitution, bounded Teaching dials, and rule-only Adaptation per Concept tag (`docs/learning/GLOSSARY.md`; `packages/learning/docs/adr/0003`, `0006`, `0009`). Every competitor's learning mode is a prompt/style the model may ignore — Claude Code says so outright ("It doesn't guarantee that something always happens") ✅, and OpenAI says study mode "can be inconsistent" because it is system instructions ✅.
- **The gap:** coding harnesses (Claude Code, Codex, Cursor, Aider, Cline, OpenCode, Gemini CLI) optimise for _task completion_; learning modes (Claude Learning, ChatGPT Study) are _unenforced and stateless across conversations_; course platforms (Exercism, Boot.dev) have _real code execution and tests but fixed curricula_. Nobody combines **learner-owned goals + executed code + evidence that knows how much help was given**.
- **Top proposals:** (P1) a sandboxed code runner + test-graded Practice problems so "solved" is executed, not judged; (P1) "Your hands, my map" — a repo-attached mode where the agent plans/reviews but the learner types, with attempts recorded as Independent/Assisted; (P1) predict-then-run checks; (P2) evidence-gated fading from worked example → Parsons → completion → blank problem; (P2) review queue that re-poses problems on past Sticking points (within the constitution's "no review schedules" claim rule); (P2) an "AI-reliance ledger" showing the learner how much of their code was theirs.

---

## 1. What Moko is today

| Aspect          | Fact                                                                                                                                                                                                                                           | Source                                                                                                                    |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Shape           | Tauri desktop shell starts a loopback Node sidecar that owns the agent loop and SQLite learning store                                                                                                                                          | `packages/agent/docs/adr/0001-node-sidecar.md`, `0003-sidecar-owned-learning-state.md`                                    |
| Runtime         | pi (`pi-ai`, `pi-agent-core`) chosen for BYO subscription OAuth                                                                                                                                                                                | `0001-node-sidecar.md`; `docs/research/2026-11-12-pi-vs-opencode-sdk.md`                                                  |
| Audience        | "a calm desktop learning partner for self-directed adults" — domain-general, not coding-specific                                                                                                                                               | `packages/learning/src/tutor-constitution.ts:5`                                                                           |
| Accounts        | Learner-owned subscription sign-in or API key; one Selected provider account app-wide                                                                                                                                                          | `docs/learning/GLOSSARY.md` (Provider account); `packages/agent/src/session/*`, ADR `0002-vendored-multi-account-auth.md` |
| Organisation    | Projects (goal + sources + evidence) and Standalone chats                                                                                                                                                                                      | GLOSSARY: Project, Project source, Standalone chat; `gui/src/routes/project.tsx`, `chat.tsx`                              |
| Grounding       | Project source excerpts only sent after a Grounding confirmation per Eligible provider account                                                                                                                                                 | GLOSSARY: Grounded turn; `packages/learning/src/grounding.ts`                                                             |
| Practice        | Focus surface; Practice problems with hidden Prepared solution; Hint vs Clarification distinction; Independent vs Assisted attempts; reveal is recorded                                                                                        | GLOSSARY: Focus … Prepared solution; `packages/learning/src/focus*.ts`; `gui/src/routes/focus.tsx`, `practice.tsx`        |
| Evidence        | Learning evidence, Attempt outcome (solved/partial/not yet), Corrections append-only, Scope state derived by Concept tag                                                                                                                       | ADRs `0001`, `0005`; `scope-state.ts`, `attempt-projection.ts`                                                            |
| Pedagogy rules  | Tutor constitution: hard rules (no hidden-solution leaks, no mastery %/review schedules, no learning-style inference, honour "just explain"/"skip") + waivable principles (retrieval, graded hints, switch to explicit instruction when stuck) | `tutor-constitution.ts`; ADR `0003-two-tier-tutor-constitution.md`                                                        |
| Adaptation      | Teaching dials (guidance, sequence, hint start, questioning, depth); rule-only one-step moves on Sticking point / Demonstrated; learner overrides win; undo                                                                                    | ADRs `0006`, `0007`, `0009`; `adaptation.ts`, `teaching-policy.ts`                                                        |
| Learner profile | Stated vs Observed entries, observed ones cite evidence and carry confidence                                                                                                                                                                   | ADR `0004`; `learner-profile.ts`                                                                                          |
| Continuity      | Focus recap: dated, cited to attempts, ≤1 next step; Reused attempts across Projects                                                                                                                                                           | GLOSSARY; `reuse.ts`, `gui/src/components/focus-recap.tsx`                                                                |
| **Absent**      | No file system, shell, code execution, repo attachment, editor, test runner, or diff view; no scheduled retrieval                                                                                                                              | `toolsForMode` returns only learning tools (`learning-tools.ts:510-533`); constitution forbids claiming review schedules  |

Prior research already in repo that this builds on: `docs/research/2026-11-30-learnharness-teaching-practice-learner-state.md` (LearnHarness has no spaced repetition and practice outcomes don't leave the session) and `docs/research/2026-11-30-matt-pocock-teach-learning-workflow.md`.

---

## 2. Competitor landscape

| Product                                          | Primary goal                     | Learning affordance                                                                                                              | Enforced or prompted?                                                                     | Cross-session learner state            | Runs learner code / tests?   | Source                                                                                                                                                                |
| ------------------------------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Claude Code**                                  | Complete SWE tasks               | Output styles _Explanatory_ (`★ Insight` blocks) and _Learning_ (leaves `TODO(human)` for design-decision code, then reviews it) | Prompted; docs: "nothing enforces it"                                                     | None beyond CLAUDE.md/memory files     | Yes (agent runs them)        | ✅ https://code.claude.com/docs/en/output-styles                                                                                                                      |
| **OpenAI Codex CLI**                             | Complete SWE tasks, sandboxed    | None documented; AGENTS.md instructions only                                                                                     | —                                                                                         | AGENTS.md                              | Yes, sandboxed               | ◐ https://github.com/openai/codex (repo confirms local coding agent, no learning mode); Codex docs sidebar lists _Sandboxing_ and _AGENTS.md_ pages, not read in full |
| **Cursor**                                       | AI IDE (Agent, Tab)              | Ask mode / rules; no tutoring mode documented                                                                                    | Prompted via rules                                                                        | Rules/memories                         | Yes (agent terminal)         | 🔎 https://docs.cursor.com                                                                                                                                            |
| **Aider**                                        | Pair-programming in git          | `code`, `ask` (no edits), `architect` (planner + editor model) and `help` modes ✅; auto-commit per change 🔎                    | —                                                                                         | Repo + git history                     | Lint/test commands it runs   | ✅ https://aider.chat/docs/usage/modes.html ; 🔎 https://aider.chat/docs/git.html                                                                                     |
| **Cline**                                        | VS Code agent                    | Plan/Act modes (Plan "cannot modify any files or execute commands") ✅; per-action approval 🔎                                   | Plan mode is enforced, pedagogy is not                                                    | Memory-bank convention (user files) 🔎 | Yes                          | ✅ https://docs.cline.bot/core-workflows/plan-and-act                                                                                                                 |
| **OpenCode**                                     | Terminal agent                   | Plan/build agents, custom agents via prompt                                                                                      | Prompted                                                                                  | AGENTS.md                              | Yes                          | 🔎 https://opencode.ai/docs ; see `docs/research/2026-11-12-pi-vs-opencode-sdk.md`                                                                                    |
| **Gemini CLI**                                   | Terminal agent                   | GEMINI.md context; no learning mode documented                                                                                   | —                                                                                         | GEMINI.md                              | Yes                          | 🔎 https://github.com/google-gemini/gemini-cli                                                                                                                        |
| **GitHub Copilot**                               | Completion + chat + coding agent | Explain/`/explain`; education access for students                                                                                | —                                                                                         | Custom instructions                    | Coding agent runs in Actions | 🔎 https://docs.github.com/en/copilot                                                                                                                                 |
| **Claude Learning mode (claude.ai / Education)** | Socratic study help              | Style dropdown "Learning"; guiding questions; works in Projects                                                                  | Prompted; toggled off in one click                                                        | Projects (files), no attempt model     | No                           | 🔎 https://www.anthropic.com/news/introducing-claude-for-education                                                                                                    |
| **ChatGPT Study mode**                           | Step-by-step study help          | Guiding questions, scaffolding, knowledge checks                                                                                 | "Custom system instructions"; "can be inconsistent"; progress tracking listed as _future_ | None (stated as future work)           | No                           | ✅ https://openai.com/index/chatgpt-study-mode/                                                                                                                       |
| **Exercism**                                     | Language fluency practice        | Fixed exercises, test suites, human mentoring, learning-mode syllabus                                                            | Tests enforce correctness                                                                 | Track progress                         | Yes, test runners            | 🔎 https://exercism.org/docs                                                                                                                                          |
| **Boot.dev**                                     | Backend dev curriculum           | Fixed lessons with graded code; "Boots" AI tutor                                                                                 | Tests enforce correctness                                                                 | Course progress                        | Yes, in browser/CLI          | 🔎 https://www.boot.dev                                                                                                                                               |

Observations (💭 from the table): (a) only course platforms _verify by execution_, and their curricula are authored, not learner-goal-driven; (b) no product records _how much help_ preceded an attempt — Moko's Independent/Assisted distinction is unique among these; (c) every agent learning mode is a prompt layer over a task-completion agent, so the agent's default incentive (finish the task) leaks through.

---

## 3. Gaps and opportunities

1. **Moko can't touch code.** For coding learners, a judged-by-LLM "solved" is weaker evidence than tests passing — and LLM graders are fallible, which is why Moko needed Corrections in the first place (GLOSSARY: Correction).
2. **Unguarded AI help harms learning.** In a field experiment with nearly 1,000 high-school maths students, GPT-4 "GPT Base" raised practice grades (+48%) but students then scored 17% worse than never-access peers once access was removed; "GPT Tutor" (+127% in practice) with learning safeguards largely mitigated the harm (Bastani, Bastani, Sungu, Ge, Kabakcı & Mariman, "Generative AI without guardrails can harm learning", _PNAS_ 2025, https://doi.org/10.1073/pnas.2422633122 ✅ via Crossref/abstract). Note the safeguards were _prompts_ — evidence that guardrails help, not specifically that enforcement beats prompting. In a qualitative lab study (21 novices; observation, interviews, eye tracking), GenAI helped students who weren't struggling but compounded or introduced metacognitive difficulties for those who were, who often overestimated their performance (Prather et al., "The Widening Gap", ICER 2024, https://doi.org/10.1145/3632620.3671116 ✅). Small-n and qualitative: supports the motivation, not effect sizes. Together these motivate guardrailed help; the enforcement-over-prompts stance is Moko's design inference 💭.
3. **Well-designed AI tutoring can help.** An RCT with college students found that a custom AI tutor built on the same pedagogical best practices as the in-class lessons produced significantly more learning in less time than in-class active learning (Kestin, Miller, Klales, Milbourne & Ponti, _Scientific Reports_ 2025, https://doi.org/10.1038/s41598-025-97652-6 ✅; Harvard physics setting per the paper body, not re-read).
4. **No retrieval over time.** Testing effect (Roediger & Karpicke 2006, "Test-Enhanced Learning", _Psychological Science_, https://doi.org/10.1111/j.1467-9280.2006.01693.x ✅ metadata) and spacing (Cepeda, Pashler, Vul, Wixted & Rohrer 2006, _Psychological Bulletin_ meta-analysis of verbal recall, https://doi.org/10.1037/0033-2909.132.3.354 ✅ metadata) are among the most robust effects; Moko has Focus but nothing brings old Sticking points back. Note the hard rule "Never claim … review schedules" (`tutor-constitution.ts`) constrains _claims_, so any resurfacing must be framed as an offer, not a schedule — maintainer call.
5. **No fading path.** Worked examples beat problem-solving for novices (Sweller & Cooper 1985, algebra, _Cognition and Instruction_, https://doi.org/10.1207/s1532690xci0201_3 ✅ metadata) but reverse for experts (expertise-reversal, Kalyuga, Ayres, Chandler & Sweller 2003, _Educational Psychologist_, https://doi.org/10.1207/S15326985EP3801_4 ✅ metadata). Moko's per-tag dials + Demonstrated rule are the natural trigger for fading, but problems have no _format_ dimension.
6. **Productive failure / desirable difficulties** (Kapur 2008, "Productive Failure", _Cognition and Instruction_, https://doi.org/10.1080/07370000802212669 ✅ metadata; Bjork 1994, "Memory and metamemory considerations in the training of human beings", in Metcalfe & Shimamura (eds.) _Metacognition: Knowing about Knowing_, MIT Press 🔎 not fetched — no DOI) justify letting learners attempt before instruction — Moko already defaults that way (D3 hint start, graded hints) but can't let a learner _fail against real output_.

---

## 4. Ranked feature proposals

### P1-A. Executable Practice problems (sandboxed runner + test-graded outcomes)

- **Learner problem:** "Did my code actually work?" is answered by a model's opinion today.
- **Competitors:** Coding agents run code for _themselves_, not to grade a learner (Claude Code Learning style reviews `TODO(human)` with an Insight, no recorded outcome ✅). Exercism/Boot.dev grade by tests but only on authored exercises 🔎.
- **Fit:** Extend `propose_practice_problem` (`learning-tools.ts:163`) with optional `language`, `starterCode`, hidden `tests` stored like the Prepared solution (kept out of reads/SSE/model requests per GLOSSARY); `give_attempt_feedback` (`:219`) receives test results as data; Attempt outcome becomes solved only when tests pass. Runner lives in the sidecar (it already owns process/state, ADR `0001`) — e.g. a WASM runtime (Pyodide/QuickJS) to avoid shipping native toolchains (ADR `docs/adr/0001-isolate-native-development-tooling.md`). GUI: code editor in `gui/src/components/practice/`.
- **Scope:** L (contract fields in `packages/agent-contract/src/focus.ts`, runner, editor, test-result evidence). Start with Python/JS in WASM.
- **Evidence:** Feedback should be task-level and actionable (Hattie & Timperley 2007, "The Power of Feedback", _Review of Educational Research_, https://doi.org/10.3102/003465430298487 ✅ metadata).

### P1-B. "Your hands, my map" repo mode

- **Learner problem:** People learning by building their own project get an agent that writes everything (the Bastani "Base" failure).
- **Competitors:** Claude Code Learning style is closest but leaves only "a few lines" and is unenforced ✅; Cline/Aider gate _actions_ not _authorship_ 🔎.
- **Fit:** Attach a folder as a Project source variant (`project-sources.ts`, ADR `0002-preserve-project-source-identity.md`) with read-only access; new turn mode alongside `normal/problem/feedback/help` in `toolsForMode` where the agent may read and propose a plan + checkpoints but has **no write tool**. Each checkpoint the learner completes is recorded as an attempt with Independent/Assisted classification from which hints were taken. Grounding confirmation already gates what code leaves the machine.
- **Scope:** L. Read-only file tools first; diff review of learner commits second.

### P1-C. Predict-then-run checks

- **Learner problem:** Learners read code without forming a model of what it does.
- **Competitors:** None record a prediction before execution (💭 from table).
- **Fit:** `ask_check_question` (`:136`) variant with a code snippet; learner commits a predicted output, then the runner (P1-A) executes; mismatch becomes Learning evidence + Concept tag. Constitution already favours "retrieval, prediction, or explanation".
- **Scope:** M once P1-A exists. **Evidence:** self-explanation (Chi, De Leeuw, Chiu & LaVancher 1994, _Cognitive Science_, https://doi.org/10.1207/s15516709cog1803_3 ✅ metadata); testing effect (above).

### P2-A. Evidence-gated fading of problem format

- **Learner problem:** Novices drown in blank-file problems; experts are bored by worked examples.
- **Fit:** Add a format ladder (worked example → Parsons problem → completion → blank) as levels of an existing dial (D1 guidance) per Concept tag; ADR `0009` rule moves it on Demonstrated/Sticking point. Needs an ADR amendment since `0009` restricts which dials move.
- **Scope:** M. **Evidence:** Sweller & Cooper 1985; Kalyuga et al. 2003; Parsons problems as efficient practice — 2D Parsons problems with distractors took significantly less time than fixing or writing equivalent code, with no significant difference in learning or one-week retention (Ericson, Margulieux & Rick, Koli Calling 2017, https://doi.org/10.1145/3141880.3141895 ✅).

### P2-B. Return-to-sticking-points offers

- **Learner problem:** Things "learned" in one session evaporate.
- **Fit:** Focus recap (`focus-recap.tsx`, `focus.ts`) already offers ≤1 next step; let it offer a fresh problem on a tag whose last outcome was a Sticking point, after a gap. Rule-based off Scope state, no new model call. Must not phrase as a schedule or mastery claim (hard rule).
- **Scope:** S–M. **Evidence:** Cepeda 2006; Roediger & Karpicke 2006.

### P2-C. AI-reliance ledger

- **Learner problem:** Learners can't see how dependent they've become.
- **Fit:** Pure projection over existing attempt data (`attempt-projection.ts`, `scope-state.ts`): share of Independent vs Assisted vs revealed per tag over time, shown in the Project view. Cited facts, never verdicts — consistent with ADR `0005`.
- **Scope:** S. **Evidence:** metacognitive-difficulty findings (Prather et al. 2024).

### P3-A. Error-message coach

Learner pastes/produces a runtime error; agent must ask for a hypothesis before explaining (a Clarification vs Hint split already exists). S once P1-A exists.

### P3-B. Exportable evidence portfolio

Export cited attempts per Concept tag (Markdown) — useful for self-taught learners showing work. S; reads only existing store.

---

## 5. Open questions for the maintainer

1. Is coding a target domain, or should coding features stay a plugin on a domain-general tutor? (Constitution says "self-directed adults", no domain.)
2. Does "Never claim … review schedules" forbid _offering_ spaced return, or only _claiming_ one? P2-B depends on this.
3. Runner: WASM-only (portable, limited languages) vs learner's local toolchain (powerful, conflicts with ADR `docs/adr/0001-isolate-native-development-tooling.md` intent?)
4. Should test pass/fail override model feedback, or be evidence the model must cite? (Affects Correction semantics.)
5. Is repo access via Grounding confirmation sufficient consent for sending code excerpts to the provider?

## 6. Unverified / gaps

- Competitor rows marked 🔎 were not re-fetched this session; product features change quickly — verify before external use.
- Papers (2026-12-10 pass): all 11 DOIs resolve with the cited authors, year, venue and title (Crossref). Abstracts read for Bastani, Kestin, Prather, Ericson; classic-effect papers (Roediger, Cepeda, Sweller, Kalyuga, Kapur, Chi, Hattie) checked for metadata only — claims are their standard textbook findings. Bjork 1994 is a book chapter, not fetched. No correction changes any proposal's rationale or ranking; Bastani and Prather wording was narrowed (prompt-based guardrails; small qualitative study).
- Competitors spot-checked: Aider modes ✅, Cline Plan/Act ✅, Codex repo ◐. Cursor, OpenCode, Gemini CLI, Copilot, Exercism, Boot.dev, Claude for Education remain 🔎.
- I did not run Moko; all Moko claims are from source and docs at `63b413f`.

## Sources

**Repo:** `packages/learning/src/tutor-constitution.ts`; `packages/agent/src/routes/chat/learning-tools.ts`; `docs/learning/GLOSSARY.md`; `packages/agent/docs/adr/0001-node-sidecar.md`, `0002`, `0003`; `packages/learning/docs/adr/0001`–`0009`; `docs/research/2026-11-30-*.md`; `docs/research/2026-11-12-pi-vs-opencode-sdk.md`.

**Products:** https://code.claude.com/docs/en/output-styles ✅ · https://openai.com/index/chatgpt-study-mode/ ✅ · https://www.anthropic.com/news/introducing-claude-for-education · https://github.com/openai/codex · https://docs.cursor.com · https://aider.chat/docs/usage/modes.html · https://docs.cline.bot · https://opencode.ai/docs · https://github.com/google-gemini/gemini-cli · https://docs.github.com/en/copilot · https://exercism.org/docs · https://www.boot.dev

**Papers:** Bastani et al. 2025 PNAS doi:10.1073/pnas.2422633122 · Kestin et al. 2025 Sci Rep doi:10.1038/s41598-025-97652-6 · Prather et al. 2024 ICER doi:10.1145/3632620.3671116 · Roediger & Karpicke 2006 doi:10.1111/j.1467-9280.2006.01693.x · Cepeda et al. 2006 doi:10.1037/0033-2909.132.3.354 · Sweller & Cooper 1985 doi:10.1207/s1532690xci0201_3 · Kalyuga et al. 2003 doi:10.1207/S15326985EP3801_4 · Kapur 2008 doi:10.1080/07370000802212669 · Bjork 1994 (MIT Press chapter) · Chi et al. 1994 doi:10.1207/s15516709cog1803_3 · Hattie & Timperley 2007 doi:10.3102/003465430298487 · Ericson et al. 2017 doi:10.1145/3141880.3141895

## Maintainer decisions (2026-12-10)

1. **Coding is the primary target subject.** Proposals 1–3 are in scope.
2. **"No review schedules" does not forbid return offers.** Proposal 5 is unblocked.
3. **No bundled sandbox.** The learner sets up their own environment, and moko runs code with their local toolchain.
4. **Tests vs. model feedback precedence:** open, needs research.
5. **Existing grounding consent covers sending repo code to the provider.**
