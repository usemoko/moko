# Adaptive teaching: codebase audit of existing learner and teaching state

Research for [Audit the learner and teaching state Moko already holds and how a turn prompt is assembled](https://github.com/usemoko/moko/issues/118), under the Wayfinder map [Adaptive teaching: learner model, teaching policy and tutor persona](https://github.com/usemoko/moko/issues/117). Terms follow `docs/learning/GLOSSARY.md`.

**Headline.** Moko keeps no learner-level state and no teaching policy. All learner-facing state is scoped to a single chat (teaching checks, practice skip flag, practice and attempts), with two Project-level exceptions (Project goal/path/next step, Project Focus recap) and one cross-Project channel (Reused attempts). The turn prompt is one static ~2.4k-character constitution plus per-turn sections, assembled by a single pure function that has no slot for a learner profile, scope state, or policy. Learner-stated preferences ("just explain", "quiz me first", guided sequence) are recognised only in prompt prose, apart from one regex that treats "just explain" as a check skip. The two extra model calls that exist (Project drafting and Focus refresh) are both learner-initiated HTTP requests, not event-driven. Almost every Destination element is **new**, but each has a clear existing pattern to **extend**: the dual-scope Focus tables for scope state, the `LearningEffect` + `commitTurn` path for new structured signals, `runDraftTurn` for generation calls, the append-only Correction and Focus-claim challenge flow for inspect-and-correct, and the confirmation tables for consent.

**Method.** Static reading of source at `dev` HEAD [`38297aa`](https://github.com/usemoko/moko/tree/38297aab997b6d61e380f77c0941f7d0e095fa49). No code was run. Each section separates **Observed** (read in code, with a link) from **Inference** (my reading of consequences). All links are permalinks at that commit.

[teaching]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/teaching.ts
[store]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/index.ts
[chat]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/agent/src/routes/chat.ts
[turn]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/agent/src/routes/chat/turn.ts
[tools]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/agent/src/routes/chat/learning-tools.ts
[focusroute]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/agent/src/routes/focus.ts
[projects]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/agent/src/routes/projects.ts
[reuse]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/reuse.ts
[focus]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/focus.ts
[activity]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/focus-activity.ts
[evidence]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/focus-evidence.ts
[grounding]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/grounding.ts
[contract]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/agent-contract/src/index.ts
[contractfocus]: https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/agent-contract/src/focus.ts

## 1. Learning store schema

### Observed

The **Learning record** is one SQLite database (`node:sqlite`, WAL, `foreign_keys = ON`) owned by the sidecar ([index.ts#L317-L342][store]; ADR `packages/agent/docs/adr/0003-sidecar-owned-learning-state.md`). Migrations are an append-only array of functions applied in a single transaction and tracked by `PRAGMA user_version`; `LEARNING_SCHEMA_VERSION = 12` ([index.ts#L39](https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/index.ts#L39), [#L114-L315](https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/index.ts#L114)). Feature modules own their migration function (`migrateFocus`, `migrateGrounding`, `migrateReuse`, …) and the array references them.

| #   | Migration                                              | Tables / columns                                                                                                                                                                                                                                                                                                                                                                              | Scope key                  |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| 1   | inline                                                 | `chats(id, title, created_at)`, `messages(chat_id, role, text, created_at, provider, account, model)`                                                                                                                                                                                                                                                                                         | chat                       |
| 2   | inline                                                 | `projects(id, title, goal, path JSON, next_step, created_at)`, `project_goal_history`, `chats.project_id`, `teaching_checks(chat_id, question, outcome pending/skipped/answered, created_at)`, `practice_problems(chat_id, statement, draft, status, solution, created_at)`, `practice_attempts(problem_id UNIQUE, response, classification, feedback_text, feedback_provider/account/model)` | Project; chat              |
| 3   | inline                                                 | rebuilds attempts with `classification IN ('independent','assisted')`, adds problem status `skipped`; `practice_help(problem_id, kind hint/clarification, text, created_at)`; `practice_hint_offers(problem_id PK, id, text)`; `chats.practice_skipped`                                                                                                                                       | problem; chat              |
| 4–5 | `migrateProjectSources`, `migrateProjectSourceImports` | `project_sources`, `project_source_passages`                                                                                                                                                                                                                                                                                                                                                  | Project                    |
| 6   | `migrateFocus`                                         | `focus_recaps(chat_id PK, claims_json, next_step_json, generated_at, provider, account, model)`                                                                                                                                                                                                                                                                                               | chat                       |
| 7   | `migrateGrounding`                                     | `grounding_confirmations(project_id, provider, account, confirmed_at)`                                                                                                                                                                                                                                                                                                                        | Project × account          |
| 8   | inline                                                 | `messages.grounding` (JSON)                                                                                                                                                                                                                                                                                                                                                                   | message                    |
| 9   | inline                                                 | `practice_solution_passages(problem_id, passage_id)`                                                                                                                                                                                                                                                                                                                                          | problem                    |
| 10  | `migrateProjectFocus`                                  | `project_focus_recaps(project_id PK, claims_json, next_step_json, generated_at, goal_at_generation, provider, account, model)`                                                                                                                                                                                                                                                                | Project                    |
| 11  | `migrateFeedbackCorrections`                           | `feedback_corrections(id, attempt_id, text, provider, account, model, created_at)`                                                                                                                                                                                                                                                                                                            | attempt                    |
| 12  | `migrateReuse`                                         | `messages.reused_evidence`, `reuse_confirmations(project_id, provider, account, confirmed_at)`, `project_focus_attempts(project_id, attempt_id)` + two triggers invalidating Project Focus when a dependency attempt is deleted                                                                                                                                                               | Project × account; Project |

Sources: [focus.ts#L131-L158][focus], [grounding.ts#L18-L30][grounding], [reuse.ts#L48-L93][reuse], `attempt-projection.ts#L36-L50`, `project-sources.ts#L79-L143`.

### Entity / relationship inventory

```
Project 1─* project_goal_history
Project 1─* Chat (chats.project_id NULL ⇒ Standalone chat)
Project 1─* Project source 1─* passage
Project 1─0..1 project_focus_recap ─* project_focus_attempts ─→ attempt (any Project)
Project 1─* grounding_confirmations (per provider,account)
Project 1─* reuse_confirmations     (per provider,account)
Chat 1─* message            (assistant rows carry provider/account/model, grounding, reused_evidence)
Chat 1─* teaching_check     (pending | skipped | answered)
Chat 1─* practice_problem   (active | left | skipped | revealed | submitted; hidden solution)
Chat 1─0..1 focus_recap
Chat .practice_skipped      (boolean flag)
practice_problem 1─0..1 practice_attempt (independent | assisted; feedback + attribution)
practice_problem 1─* practice_help (hint | clarification, created_at)
practice_problem 1─0..1 practice_hint_offer (pending only; deleted on accept/decline)
practice_problem 1─* practice_solution_passages
practice_attempt 1─* feedback_corrections (append-only, attributed)
```

### Observed details that matter for adaptation evidence

- `practice_attempts` has **no timestamp column**; recency comes from `practice_problems.created_at` ([index.ts#L222-L231](https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/index.ts#L222)).
- A **declined hint leaves no trace**: `decline-hint` deletes the offer row ([index.ts#L875-L883](https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/index.ts#L875)). Accepting inserts a `practice_help` row and deletes the offer.
- `teaching_checks` stores the question and outcome but **not the learner's answer** and has no attribution ([index.ts#L156-L163](https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/index.ts#L156)).
- `practice_skipped` is a per-**chat** flag, set on a practice `skip` action and cleared when a new problem is recorded ([index.ts#L890-L896](https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/index.ts#L890), [#L1036](https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/index.ts#L1036)).
- Attempt classification is derived, not model-decided: `submit` marks the attempt `assisted` iff a `hint` row exists in `practice_help` ([index.ts#L835-L853](https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/learning/src/index.ts#L835)).
- Model-produced rows carry `(provider, account, model)` attribution: assistant messages, feedback, corrections, Focus recaps. Teaching checks, hints, clarifications and problems do not.
- Structured JSON is stored in `TEXT` columns (`projects.path`, `claims_json`, `next_step_json`, `messages.grounding`) and re-validated on read (`focus-model.ts` `parseStoredClaims`).

## 2. How a turn prompt is assembled

### Data-flow sketch of one turn (Observed)

```
POST /chat (ChatRequest: text | action practice | action feedback)       chat.ts#L626
 └─ resolveTurn                                                           chat.ts#L309
     ├─ session.prepareTurn() → model, Selected provider account, credential
     ├─ learning.readChat(chatId, {forProvider}) → history (drops reused_evidence msgs)
     ├─ resolveMode → mode, userText, effectsPrelude (skip | answered-check)   chat.ts#L68
     ├─ learning.teachingState / readPractice / readProject / practiceSkipped
     ├─ resolveGrounding → source excerpts or a gate (unavailable / confirmation)
     ├─ focus.resolveDiscussion / resolveProjectDiscussion (if a Focus claim is attached)
     ├─ learning.reuse.select(projectId, query) → Reused attempts (+ confirmation gate)
     ├─ buildTeachingSystemPrompt({...})                                  teaching.ts#L141
     └─ history = stored messages (+ grounded replies filtered) + new user message
 └─ streamSSE: gate frame and stop, or streamChat(ctx)                    turn.ts#L390
     └─ runTurn: new pi Agent(systemPrompt, toolsForMode(run))            turn.ts#L271
         ├─ tools push LearningEffects into run.effects                   learning-tools.ts
         ├─ structured modes: one provider call, deltas suppressed
         └─ writeDone → persistCompletedTurn → learning.commitTurn(effects) index.ts#L625
             (one transaction: structured effects, title, user+assistant messages, check effects)
```

### Every input to `buildTeachingSystemPrompt` and its source (Observed)

Signature: [teaching.ts#L141-L180][teaching]. Call site: [chat.ts#L495-L514][chat].

| Input                             | Source in `resolveTurn`                                                                                                                                                        | Rendered as                                                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| (always) `TEACHING_SYSTEM_PROMPT` | constant, [teaching.ts#L7-L28][teaching]                                                                                                                                       | first section                                                                                                             |
| `mode`                            | `resolveMode` ([chat.ts#L68-L171][chat])                                                                                                                                       | final "Turn mode: …" section                                                                                              |
| `project`                         | `learning.readProject(chat.projectId)`                                                                                                                                         | title, goal, suggested path, next step                                                                                    |
| `topic`                           | Standalone chat title (first prompt, ≤72 chars) when no Project                                                                                                                | "Standalone topic"                                                                                                        |
| `practice`                        | `learning.readPractice(chatId)` (latest problem)                                                                                                                               | `safePracticeExcerpt`: statement, draft, accepted help, attempt, feedback, corrections; solution only after submit/reveal |
| `omitPracticeSolution`            | `learning.isSourceBackedPractice`                                                                                                                                              | hides solution of source-backed problem                                                                                   |
| `pendingCheck`, `skippedChecks`   | `learning.teachingState(chatId)` (counts on `teaching_checks`, [index.ts#L966-L978][store])                                                                                    | "Teaching state: …" lines                                                                                                 |
| `skipThisTurn`                    | `pendingCheck && isCheckSkipText(text)`                                                                                                                                        | skip acknowledgement line                                                                                                 |
| `practiceSkipped`                 | `chats.practice_skipped`                                                                                                                                                       | "do not upsell practice" line (not in problem mode)                                                                       |
| `feedback`                        | submitted attempt + prepared solution (feedback action)                                                                                                                        | inside feedback mode section                                                                                              |
| `sourceExcerpts`                  | `resolveGrounding` → `selectGroundingExcerpts` (budget 6000 chars, [grounding.ts#L32][grounding])                                                                              | "Project source excerpts"                                                                                                 |
| `reusedAttempts`                  | `learning.reuse.select(projectId, query)` (≤8 attempts, ≤12 000 chars, [reuse.ts#L38-L39][reuse]); empty for general help, Project-claim discussion, or when a gate is pending | JSON "Confirmed evidence from other Projects"                                                                             |
| `discussion`                      | attached Focus claim resolved server-side                                                                                                                                      | claim text, uncertainty, cited attempts                                                                                   |

Nothing about the learner beyond this scope (no profile, preferences, or history outside the chat/Project) is an input.

### Turn modes and tools per mode (Observed)

`resolveMode` order ([chat.ts#L92-L170][chat]): `action: 'practice'` → `problem` (409 if unfinished practice); `action: 'feedback'` → `feedback`; latest problem `active` → `help`; `requestsPracticeProblem(text)` regex ([teaching.ts#L53-L87][teaching]) → `problem`; otherwise `normal`.

| Mode       | Tools ([learning-tools.ts#L350-L366][tools])                                                   | Effects produced                                 |
| ---------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `normal`   | `ask_check_question`, `correct_feedback`, + `revise_focus` only when a Focus claim is attached | `check`, `correction`, `focus-revise`            |
| `problem`  | `propose_practice_problem`                                                                     | `problem`                                        |
| `feedback` | `give_attempt_feedback`                                                                        | `feedback`                                       |
| `help`     | `offer_hint`, `record_clarification`, `mark_solution_seen`                                     | `hint-offered`, `clarification`, `solution-seen` |

Structured modes (`problem`, `feedback`, `help`) are capped at one provider request and suppress streaming deltas ([turn.ts#L72-L74][turn], [#L283-L309][turn]); every tool call terminates the turn (`afterToolCall: terminate`).

### Token size (Observed char counts; token figures are Inference)

- Static `TEACHING_SYSTEM_PROMPT`: **2 363 characters, 381 words** (measured). At ~4 chars/token that is roughly **550–600 tokens**.
- Turn-mode section: ~250–600 characters (~60–150 tokens), plus feedback payload in feedback mode.
- Project context: ~200–800 characters typical (title, goal, ≤5 path steps).
- Practice state: unbounded by code; statement + draft + help + attempt text.
- Source excerpts: capped at 6 000 characters (~1 500 tokens).
- Reused attempts: capped at 12 000 characters of text plus JSON overhead (~3 000+ tokens).
- Focus claim discussion: unbounded by code; cited attempts in full.

Inference: an ordinary ungrounded Standalone turn sends ~700–900 system tokens; a grounded Project turn with Reused attempts can reach ~5 000. A rendered persona/policy section of a few hundred tokens is small relative to the existing grounded case.

## 3. `LearningEffect`s and other learner signal usable as adaptation evidence

`LearningEffect` union: [index.ts#L43-L59][store]. Effects are accumulated during the turn and written only in `commitTurn` after a successful reply ([index.ts#L625-L716][store]); structured ones are validated and reject the whole commit on failure (`StructuredEffectRejected`).

| Signal                         | Written by                                                   | When                    | Stored where                                                                                            | Usable as evidence of                                                    |
| ------------------------------ | ------------------------------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `check` (question)             | `ask_check_question`, normal mode                            | commit of that turn     | `teaching_checks` row `pending` (previous pending → `answered`)                                         | Moko chose to diagnose first                                             |
| `skip`                         | `resolveMode` prelude when `pendingCheck && isCheckSkipText` | commit of the next turn | `teaching_checks.outcome = 'skipped'`                                                                   | learner declined a check (includes "just explain", "I don't know")       |
| `answered-check`               | prelude for any non-skip text while a check is pending       | commit of next turn     | `outcome = 'answered'`                                                                                  | only that the learner replied; correctness not judged, answer not linked |
| `problem`                      | `propose_practice_problem`                                   | commit                  | `practice_problems`, `practice_solution_passages`; clears `practice_skipped`                            | practice was opened                                                      |
| `hint-offered`                 | `offer_hint`, help mode                                      | commit                  | `practice_hint_offers`                                                                                  | learner asked for help on a problem                                      |
| (action) accept / decline hint | `POST practice` action                                       | immediate               | accept → `practice_help(kind 'hint')`; decline → offer deleted, **no record**                           | accept → attempt becomes Assisted                                        |
| `clarification`                | `record_clarification`                                       | commit                  | `practice_help(kind 'clarification')`                                                                   | learner needed the problem's assumptions clarified                       |
| `solution-seen`                | `mark_solution_seen`                                         | commit                  | problem status `revealed`                                                                               | solution given away                                                      |
| (action) submit                | practice action                                              | immediate               | `practice_attempts` with derived classification                                                         | **Independent vs Assisted attempt** — the strongest existing signal      |
| (action) skip / reveal / leave | practice action                                              | immediate               | problem status; `skip` sets `chats.practice_skipped`                                                    | avoidance or deferral of practice                                        |
| `feedback`                     | `give_attempt_feedback`                                      | commit                  | `practice_attempts.feedback_*` with attribution                                                         | model judgement of the attempt (free text, no rubric fields)             |
| `correction`                   | `correct_feedback`                                           | commit                  | `feedback_corrections`, append-only, attributed                                                         | earlier judgement was wrong                                              |
| `focus-revise`                 | `revise_focus` after a challenge                             | commit                  | replaces `focus_recaps`/`project_focus_recaps` claims, attributed                                       | learner successfully disputed a claim; `uncertain` flag                  |
| Focus claims                   | Focus refresh (section 5)                                    | on learner request      | `claims_json` (cited attempt ids, `uncertain`, Project: `work`, `role` progress/groundwork/uncertainty) | the only synthesised, cited interpretation of evidence                   |

Also read-time heuristics over message text in Focus ([focus-activity.ts#L6-L11][activity], `focus-model.ts#L20-L21`): `EXPLICIT_REQUEST`, `STICKING_POINT`, `SELF_REPORT` regexes choose the required next-step kind (`explicit-request`, `sticking-point`, `resume`, `fresh-problem`, `continue`). These are computed on demand, never persisted.

Inference: the usable adaptation evidence is attempt classification, help kinds, skips (check and practice), corrections, and Focus claims with uncertainty. Gaps: no attempt timestamp, no record of declined hints, no check answers, feedback is unstructured prose, and "just explain" is conflated with "skip"/"I don't know".

## 4. Learner-level / cross-scope state and preference recognition

### Observed

- **No learner table exists.** Nothing in `packages/learning` is keyed by learner; the database is per-installation and implicitly single-learner.
- **Cross-scope state:** Reused attempts only. `selectReuseAttempts` takes submitted attempts from chats in _other Projects_ (inner `JOIN projects`, so **Standalone chat attempts are never reused**), ranks by token overlap with query + goal, and caps 8 / 12 000 chars ([reuse.ts#L135-L184][reuse]). Sending them is gated per `(project, provider, account)` in `reuse_confirmations`. `project_focus_attempts` records which reused attempts a Project Focus recap depends on.
- **App-wide state outside the learning store:** the Selected provider account (session/credential store, `packages/agent/src/session/selection.ts`) and the GUI theme preference in `localStorage` (`gui/src/lib/theme.ts`). Neither touches teaching.
- **Scope-level teaching state is per chat, not per Project.** `teaching_checks` and `practice_skipped` are keyed by `chat_id`; a new chat in the same Project starts with zero skipped checks and practice not skipped. The prompt line nevertheless says "Practice was skipped in this scope" ([teaching.ts#L306-L310][teaching]).
- **Preference recognition:**
  - "just explain", "quiz me first", "guided sequence", "skip", "I don't know": prompt prose only ([teaching.ts#L10-L13][teaching]).
  - `isCheckSkipText` exact-matches "skip", "pass", "idk", "not sure", "just explain" and similar, **only while a check is pending**, turning them into a `skip` effect ([teaching.ts#L30-L51][teaching], [chat.ts#L138-L144][chat]).
  - `requestsPracticeProblem` regex routes "give me a problem" phrasings to problem mode ([teaching.ts#L53-L87][teaching]).
  - Focus regexes (above) read requests and self-reports at recap time.
  - None of these is persisted as a preference; nothing carries across chats.

## 5. Extra model calls outside the teaching turn

### Observed

| Call                     | Route                                                      | Trigger                                                                  | Mechanism                                                                                                                                                                            | Output handling                                                                                                | Persisted                                                                  |
| ------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Project drafting         | `POST /projects/draft` ([projects.ts#L112-L141][projects]) | Learner, during Project creation (`gui/src/lib/chat.ts#L165`)            | `runDraftTurn`: one non-streaming `completeSimple` with `DRAFT_SYSTEM_PROMPT` and a single forced-shape tool `draft_project` (JSON Schema params) ([projects.ts#L21-L105][projects]) | tool arguments validated with ArkType `ProjectDraftResult`; 502 on failure                                     | No: returned to GUI, saved only when learner confirms via `POST /projects` |
| Standalone Focus refresh | `POST /chats/:chatId/focus/refresh`                        | Learner clicks refresh (`gui/src/components/use-focus-recap.ts#L69-L80`) | reuses `streamChat` with `FOCUS_SYSTEM_PROMPT`, evidence JSON as the only user message, `mode: 'normal'` ([focus.ts#L20-L30, L184-L223][focusroute])                                 | `saveModelOutput` parses JSON, validates with ArkType, filters claims to cited attempts, forces next-step kind | `focus_recaps` with attribution                                            |
| Project Focus refresh    | `POST /projects/:projectId/focus/refresh`                  | Learner clicks refresh                                                   | same, `PROJECT_FOCUS_SYSTEM_PROMPT`; first selects Reused attempts and returns a `confirmation-required` SSE frame if not confirmed ([focus.ts#L344-L376][focusroute])               | `saveProjectModelOutput` with goal snapshot                                                                    | `project_focus_recaps`, `project_focus_attempts`                           |

Both use `session.prepareTurn()` to get the Selected provider account, so they spend the learner's quota like a turn. Evidence for Focus is built deterministically in `focus-evidence.ts` (last 12 / 20 messages, open problems, attempts, reuse attempts, `requiredNextStepKind`) ([focus-evidence.ts#L162-L234][evidence]).

Observed incidental: Focus refresh runs with `mode: 'normal'`, so `toolsForMode` exposes `ask_check_question` and `correct_feedback` to the recap call; its `persistCompletedTurn` ignores effects ([focus.ts#L184-L223][focusroute]).

Inference: there is **no event-driven or background generation** today, no job queue and no post-commit hook. All extra calls are synchronous responses to an explicit learner action. `runDraftTurn` (non-streaming, one forced tool, ArkType-validated, nothing persisted until accepted) is the cleaner precedent for policy/persona generation; Focus refresh is the precedent for "generate from deterministic evidence JSON, validate, persist with attribution and a goal snapshot".

## 6. Contract and schema conventions (`packages/agent-contract`)

### Observed

- ArkType `type(...)` for every schema; a schema `const` and its inferred `type` share one exported name ([index.ts#L1-L15][contract]; `focus.ts` disables `no-redeclare` for this).
- Shared primitives: `NonBlankString` (narrow on trim), `EpochMs` (`number.integer >= 0`), ids as `string.uuid` (`ChatId`, `ProjectId`, `PracticeId`).
- Strict objects use `'+': 'reject'` (e.g. `ChatRequest`, all Focus schemas); discriminated unions via `.or(...)` on a literal `kind`/`action`/`dataKind`; optional keys as `'key?'`.
- Model-output schemas are separate and loose (`FocusModelClaim` with `attemptIds: 'unknown[]'`) and narrowed after parse in `packages/learning` ([focus.ts (contract)#L60-L80][contractfocus]).
- Sidecar validates requests with `arktypeValidator` and every response with `checked(schema, data)`, which throws "off-contract payload" ([shared.ts#L38-L44](https://github.com/usemoko/moko/blob/38297aab997b6d61e380f77c0941f7d0e095fa49/packages/agent/src/routes/shared.ts#L38)).
- Feature areas get their own module (`focus.ts`, `project-sources.ts`) exported via the `./*` subpath.
- Consent payloads: `ChatConfirmationRequiredPayload` is a union on `dataKind: 'source-excerpts' | 'reused-attempts'` ([index.ts#L374-L391][contract]).

## 7. Gaps against the map's Destination, with extend-vs-new recommendations

All of this section is **Inference**.

| Destination element                                                    | What exists                                                                                                                                                                | Gap                                                                                              | Recommendation                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stable tutor constitution                                              | `TEACHING_SYSTEM_PROMPT` mixes constitution (honesty, no mastery claims, tool boundaries) with teaching style ("prefer a short explanation", "at most one check question") | Style rules are hard-coded and not adjustable per learner or scope                               | **Extend**: split the constant into a fixed constitution and a policy-rendered style section; keep it in `teaching.ts`.                                                                                                                                                                                                                                         |
| Global learner profile (stated facts, preferences, cited observations) | Nothing; Reused attempts are the only cross-scope channel                                                                                                                  | No table, contract, route or prompt slot                                                         | **New** module in `packages/learning` (own `migrateLearnerProfile`, new migration 13+), entries with `kind` (fact / preference / observation), `source` (learner-stated / inferred), confidence, cited ids, timestamps, attribution columns matching `feedback_corrections`. New `agent-contract` module. Keep demonstrated knowledge in attempts, per the map. |
| Scope-level learner state (per Project or Standalone chat)             | Per-chat `teaching_checks`, `practice_skipped`; per-Project goal/path and Project Focus recap                                                                              | No Project-level aggregate of teaching state; chats in one Project do not share skip/check state | **New** table keyed like Focus (`project_id` xor Standalone `chat_id`), following the `focus_recaps` / `project_focus_recaps` dual-scope pattern. Decide whether `practice_skipped` and check counts lift to Project scope.                                                                                                                                     |
| Structured, versioned teaching policy                                  | Nothing                                                                                                                                                                    | No schema, versioning or storage                                                                 | **New** table with immutable versioned rows (append, never rewrite, like Corrections), ArkType schema with `'+': 'reject'`, attribution and generated-at like Focus recaps.                                                                                                                                                                                     |
| Tutor persona rendered from policy                                     | Nothing                                                                                                                                                                    | No prompt slot                                                                                   | **Extend** `buildTeachingSystemPrompt` input with a rendered persona/policy section; rendering should be deterministic code from the policy, not a stored prompt string.                                                                                                                                                                                        |
| Event-driven adaptation lifecycle                                      | `commitTurn` is the single write point; Focus refresh and drafting are learner-initiated                                                                                   | No triggers, no post-commit hook, no background calls                                            | **Extend** `commitTurn` (or its caller) to detect trigger events from committed effects; **new** generation call modelled on `runDraftTurn` (non-streaming, forced tool, ArkType-validated). Respect "no extra calls on ordinary turns".                                                                                                                        |
| Recognising learner-stated preferences                                 | Prompt prose + `isCheckSkipText` + Focus regexes                                                                                                                           | Not structured, not persisted, "just explain" conflated with skip                                | **Extend** `LearningEffect` with a preference/override effect produced by a normal-mode tool (bound like `correct_feedback`), written in `commitTurn`; or a GUI control via a new route. Avoid more regexes.                                                                                                                                                    |
| Adaptation evidence                                                    | Section 3 signals                                                                                                                                                          | Missing attempt timestamps, declined hints, check answers, structured feedback                   | **Extend** existing tables (add `practice_attempts.created_at`; record hint declines in `practice_help` or a sibling table) rather than a parallel event log.                                                                                                                                                                                                   |
| Learner inspect-and-correct                                            | Focus claim inspect, challenge via `discussion`, `revise_focus`, append-only Corrections                                                                                   | Not applicable to profile or policy                                                              | **Extend** the same pattern: inspect route, attach-to-chat reference, append-only correction/override rows.                                                                                                                                                                                                                                                     |
| Consent for profile data                                               | `grounding_confirmations`, `reuse_confirmations`, `dataKind` union                                                                                                         | No profile data kind                                                                             | **Extend** `ChatConfirmationRequiredPayload.dataKind` if the consent ticket decides profile content is a new data kind.                                                                                                                                                                                                                                         |
| Evaluation suite                                                       | None                                                                                                                                                                       | —                                                                                                | **New**, design-only (out of code scope).                                                                                                                                                                                                                                                                                                                       |

## Evidence gaps

- Token counts are character-based estimates; no tokenizer was run and no live prompt was captured.
- Typical sizes of practice state and discussion sections were not sampled from real learner data.
- GUI surfaces were checked only for call sites of drafting and Focus refresh and for client-side preference storage.
