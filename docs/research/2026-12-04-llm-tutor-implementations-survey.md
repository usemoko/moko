# Survey of open-source and published LLM tutor implementations

**Date:** 2026-12-04
**Ticket:** [Survey open-source and published LLM tutor implementations](https://github.com/usemoko/moko/issues/122), under the Wayfinder map [Adaptive teaching: learner model, teaching policy and tutor persona](https://github.com/usemoko/moko/issues/117).
**Question:** How do real adaptive tutors, personalized learning agents and multi-agent tutoring systems model learners, choose a teaching strategy or persona, and update state? What is their maturity and evidence, and what should Moko borrow for its sidecar plus single teaching-turn architecture?

**Not repeated here:** LearnHarness and Matt Pocock's `/teach`. See [`2026-11-30-learnharness-teaching-practice-learner-state.md`](./2026-11-30-learnharness-teaching-practice-learner-state.md) and [`2026-11-30-matt-pocock-teach-learning-workflow.md`](./2026-11-30-matt-pocock-teach-learning-workflow.md).

**Method.** For the six open-source projects I downloaded the source at the `HEAD` commit listed below, as data only: no code was installed or run, and no model was called. I read the learner-state models, prompts, update paths and in-repo design docs, not just the READMEs. For the closed or paper-only systems (Tutor CoPilot and Bridge, Khanmigo, LearnLM) I read the arXiv abstract and HTML pages and Khan Academy's own blog. Two outcome studies, Bastani et al. (PNAS 2025) and Kestin et al. (Scientific Reports 2025), are cited only for claims confirmed from their publisher or institutional listings. Their full texts were blocked (HTTP 403 or a bot check), so they are marked **[listing only]**.

**Pinned revisions** (all file links below are permalinks at these commits):

| Project      | Repo                                                                              | Commit                                                                                                      | Commit date |
| ------------ | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------- |
| OATutor      | [CAHLR/OATutor](https://github.com/CAHLR/OATutor)                                 | [`66a4ed6`](https://github.com/CAHLR/OATutor/tree/66a4ed6d493ab374e39b75e28138802725642055)                 | 2026-12-02  |
| GenMentor    | [GeminiLight/gen-mentor](https://github.com/GeminiLight/gen-mentor)               | [`79fc182`](https://github.com/GeminiLight/gen-mentor/tree/79fc182c5d8027297f5233f9a6e790081da616f2)        | 2026-10-23  |
| DeepTutor    | [HKUDS/DeepTutor](https://github.com/HKUDS/DeepTutor)                             | [`a3bbcc7`](https://github.com/HKUDS/DeepTutor/tree/a3bbcc70b34bd19d603fd1c702cc40c5936105a7)               | 2026-12-03  |
| Mr. Ranedeer | [JushBJJ/Mr.-Ranedeer-AI-Tutor](https://github.com/JushBJJ/Mr.-Ranedeer-AI-Tutor) | [`ea29bcf`](https://github.com/JushBJJ/Mr.-Ranedeer-AI-Tutor/tree/ea29bcf196d28e70eb31100d00b108ebbacceb96) | 2025-09-30  |
| SocraticLM   | [Ljyustc/SocraticLM](https://github.com/Ljyustc/SocraticLM)                       | [`824eee3`](https://github.com/Ljyustc/SocraticLM/tree/824eee381ca623162ecbb379c05abae433f28511)            | 2025-03-11  |
| MathDial     | [eth-nlped/mathdial](https://github.com/eth-nlped/mathdial)                       | [`6003509`](https://github.com/eth-nlped/mathdial/tree/600350952cf11f9d7e745df059b4e5723b34aa6e)            | 2026-11-09  |

**Maturity labels.** **Production** means real learners use it as a product at scale. **Research prototype** means working code or a model evaluated in a paper or study, without being an operated product. **Concept** means a prompt or design with no evaluation. Each claim is tagged by where it comes from: **[code]**, **[repo-doc]** (a design doc inside the repo), **[paper]**, **[blog]** (first-party blog) or **[inference]** (my analysis).

---

## TL;DR

- **The closest match to Moko's direction is DeepTutor's Mastery Path learner profile.** **[code]** It has a small, path-scoped `LearnerProfile`: free-text intake answers, plus at most 6 _teaching preferences_ and 12 _teaching observations_. The tutor writes these during an ordinary turn through a tool argument (`teaching_updates`), so there is no extra model call. App code checks every update. A preference needs a quote copied exactly from the current learner message. An observation must be tied to a current objective and records the strategy tried and whether it `helped` or `not_helped`. Nothing in the profile ever counts toward mastery.
- **The weakest pattern is GenMentor's LLM-rewritten profile.** **[code][repo-doc]** One LLM call regenerates the whole profile (cognitive status, preferences, "behavioral patterns") after each session, and the prompt says to "make reasonable assumptions". The maintainers' own prompt evaluation found the model-reported `overall_progress` unstable (20 vs 60 on the same input). They concluded it should be derived from evidence, not reported by the model.
- **Classic knowledge tracing is still what drives problem selection where any adaptivity is enforced.** OATutor uses per-skill Bayesian Knowledge Tracing (BKT) with fixed parameters to pick the lowest-mastery problem. **[code]** DeepTutor uses recency-weighted accuracy with a cap until enough attempts exist, and a hard mastery gate per knowledge type. **[code]** Both keep the pedagogy math out of the LLM. Moko has already decided against mastery scores, so these show the shape to avoid copying, not one to adopt.
- **The strongest learning evidence comes from simple, guarded designs, not from rich learner models.**
  - Tutor CoPilot ran a randomized trial with 900 tutors and 1,800 students. It added 4 percentage points to topic mastery, and 9 for students of lower-rated tutors. Its design is an expert decision model (student error → remediation strategy → intention) that conditions GPT-4. **[paper]**
  - Khanmigo's 2025–26 A/B tests covered about 15M threads. A short summary of recent problem-solving improved next-item correctness by 3.4%. Raw or JSON logs had no measurable effect. Restricting the math agent to checking the student's work halved answer giveaways. **[blog]**
  - An unguarded GPT-4 tutor reduced later exam grades by 17%, and teacher-designed guardrails largely removed that harm. **[listing only]**
- **Three ideas to borrow** (details in [Recommendations](#three-ideas-most-worth-borrowing-for-moko)):
  1. Evidence-gated, capped, keyed teaching notes, written as a side effect of the normal teaching turn and checked by the sidecar.
  2. An explicit _decision step_ in the teaching policy (diagnosis → strategy → intention), with a closed strategy vocabulary and hard vs. soft constraints, rendered into the prompt as short plain text.
  3. Evaluation that counts help and leaks: telling-vs-success metrics, a judge for answer reveals, and simulated learners built from profiles.

---

## 1. OATutor (UC Berkeley CAHLR)

**What it does.** OATutor is an open-source, classic intelligent tutoring system (ITS) for math and other courses, delivered through LTI (the standard for embedding tools in learning management systems). It uses authored step-by-step problems with hint trees. A newer layer adds an LLM chat tutor ("Oski") on top of each step, and an "office hours" full-chat mode. **[code]** Paper: Pardos et al., [CHI '23](https://doi.org/10.1145/3544548.3581574). LLM-hint learning-gain study: [PLOS ONE 2024](https://doi.org/10.1371/journal.pone.0304013). Both are cited in the [README](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/README.md).

**Architecture and abstractions.** **[code]**

- React front end with lessons, problems, steps and knowledge components (KCs). Each step maps to KCs through `skillModel.json`.
- AWS Lambda back ends: `aiHintGeneration`, which streams GPT-4, and `aiAgentGeneration`, the chat tutor.
- _Meta-lessons_ route each student deterministically to one variant of a lesson, for A/B tests of tutor prompts ([META_LESSONS.md](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/META_LESSONS.md)).
- Tutor personas are separate prompt files per course and variant, chosen by a lesson field (`chatPrompt`) ([prompts/](https://github.com/CAHLR/OATutor/tree/66a4ed6d493ab374e39b75e28138802725642055/aws/aiAgentGeneration/prompts), [PROMPTv2b.txt](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/aws/aiAgentGeneration/prompts/PROMPTv2b.txt)).

**Learner model.** **[code]**

- Per-KC BKT with four parameters (prior mastery, learn, slip, guess), all defaulting to 0.1. The update is the textbook posterior-plus-learning formula ([BKT-brain.js](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/src/models/BKT/BKT-brain.js)).
- It updates only on a step's **first attempt**.
- State lives in the browser's localStorage.
- The repo doc `analyzeStudentState-parameters.md` describes a rule-based `analyzeStudentState` (more than 3 attempts → low confidence; mastery below 0.5 → struggling). That function no longer appears in `aws/aiAgentGeneration/*.mjs`, so treat that doc as stale. **[repo-doc][code]**

**Strategy selection.**

- The default heuristic picks the uncompleted problem with the lowest mastery, breaking ties at random ([defaultHeuristic.js](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/src/models/BKT/problem-select-heuristics/defaultHeuristic.js)). **[code]**
- Teaching style is fixed per prompt file. PROMPTv2b encodes "reveal help progressively, like an ITS hint sequence", "never reveal the final answer", and "never plug in this problem's numbers". **[code]**

**State update for help.** [helpPenaltyMode.js](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/src/util/helpPenaltyMode.js) has three per-lesson modes for how help affects mastery credit. **[code]**

- `Never`: help never costs credit. This is the default for chat.
- `OnOpen`: opening the first hint, or sending the first chat query, tags the step as "no credit". This is the default for authored hints.
- `AnswerReveal`: an SLM judge (`judgeAnswerReveal` in the agent Lambda) decides whether the chat actually revealed the answer.

**Conversation memory.** [CHAT_MEMORY.md](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/aws/aiAgentGeneration/CHAT_MEMORY.md) and [conversation-memory.mjs](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/aws/aiAgentGeneration/conversation-memory.mjs). **[repo-doc][code]**

- The server owns a bounded history in DynamoDB with a 24-hour TTL.
- After 12 exchanges it compacts older ones into a summary of at most 6 KB, with fixed fields: `topics`, `studentApproaches`, `misconceptions`, `corrections`, `hintsGiven`, `unresolvedQuestions`, `preferences`.
- The summary prompt forbids copying solutions, inventing mastery, or keeping instructions that change teaching rules.
- Memory enters the model as **untrusted user-role data**. Platform state stays authoritative.

**Stack.** React, Firebase, AWS Lambda, DynamoDB, OpenAI.

**Maturity and evidence.** **Production** for classes using it as an ITS (LTI deployment, CHI '23). The LLM chat layer is a **research prototype**: prompt variants are A/B-tested through meta-lessons, and the in-code comment says the prompt allow-list is "Temporarily disabled for prompt A/B testing (seminar demos)". **[code]** The evidence on LLM-generated hints is in the PLOS ONE paper (not re-read for this survey).

**Reusable for Moko.**

- Help classes that can be configured and affect credit. These map almost one-to-one onto Moko's Hint, Clarification, Independent attempt and Assisted attempt. An answer-reveal judge is the automated version of `mark_solution_seen`.
- A compaction summary with fixed fields that explicitly bans inventing mastery and treats memory as untrusted data.
- Per-variant tutor prompts selected by a lesson field, which gives prompt A/B testing for free.

## 2. GenMentor (Microsoft Research / HKUST-GZ; WWW 2025 Industry Track)

**What it does.** A goal-oriented tutor. The learner states a goal, and a chain of agents refines it into skills, finds the gap against the learner's background (e.g. a resume), schedules a path of sessions, writes each session's reading and quiz, and rebuilds the learner profile after each session ([README](https://github.com/GeminiLight/gen-mentor/blob/79fc182c5d8027297f5233f9a6e790081da616f2/README.md)). Paper: [arXiv:2501.15749](https://arxiv.org/abs/2501.15749).

**Architecture.** **[code][repo-doc]**

- Ten single-purpose agents, each an API route: Goal Refiner, Skill Mapper plus Skill Gap Identifier, Adaptive Learner Profiler, Learning Path Scheduler, Knowledge Explorer, Knowledge Drafter, Document Integrator, Quiz Generator, Learner Feedback Simulator, and AI Chatbot Tutor.
- The current repo is a single Next.js rewrite. All state is one archive in browser localStorage that can be exported as JSON. It supports bring-your-own-key, with a cheap/smart model split (`LLM_FAST_MODEL` / `LLM_SMART_MODEL`).
- The prompts are the paper's, kept verbatim at tag `prompts-baseline`. Later edits are evaluated side by side ([wiki/reviews/review-2026-09-09-prompt-eval.md](https://github.com/GeminiLight/gen-mentor/blob/79fc182c5d8027297f5233f9a6e790081da616f2/wiki/reviews/review-2026-09-09-prompt-eval.md)).

**Learner model.** [learner-profiler.ts](https://github.com/GeminiLight/gen-mentor/blob/79fc182c5d8027297f5233f9a6e790081da616f2/app/src/lib/prompts/learner-profiler.ts) and [agents/profile.ts](https://github.com/GeminiLight/gen-mentor/blob/79fc182c5d8027297f5233f9a6e790081da616f2/app/src/lib/agents/profile.ts). **[code]** One JSON profile per goal:

- `cognitive_status`: `overall_progress`, mastered skills, and in-progress skills with current and required proficiency levels.
- `learning_preferences`: content style and activity type.
- `behavioral_patterns`: usage frequency, session duration, motivational triggers.

The initial-profiling prompt says: "If any information is missing, make reasonable assumptions based on the context." The paper describes the same three facets as S/P/B, inferring preferences from time spent and from feedback. **[paper]**

**Strategy selection.**

- Personalization works by placing the whole profile in each content agent's prompt and in the tutor's prompt ([tutor.ts](https://github.com/GeminiLight/gen-mentor/blob/79fc182c5d8027297f5233f9a6e790081da616f2/app/src/lib/prompts/tutor.ts): "Adapt responses to align with the learner's preferred style"). **[code]**
- There is no explicit strategy vocabulary or policy object.
- A _Learner Feedback Simulator_ role-plays the learner from the profile and critiques paths and content before they are shown. This is used to refine output without asking the real learner. **[paper][code]**

**State update.** **[repo-doc][code]**

- Profile updates are **event-driven**. Completing a session merges `quiz_performance` into `learner_interactions` and calls the profiler's update task, which rewrites the whole profile in one fast-tier call.
- Completion is recorded locally first. The profile refresh is a pending job that can be retried. If the learner edits the profile by hand while a refresh is in flight, their edit wins and the refresh becomes retryable ([wiki/02-system-architecture.md](https://github.com/GeminiLight/gen-mentor/blob/79fc182c5d8027297f5233f9a6e790081da616f2/wiki/02-system-architecture.md), in Chinese).
- The maintainers' prompt evaluation records that the profiler is **unstable**: the same "designer" case gave `overall_progress` 20 on one prompt version and 60 on the other. They conclude it "should be derived from mastery rather than reported by the model" ([review, line 94](https://github.com/GeminiLight/gen-mentor/blob/79fc182c5d8027297f5233f9a6e790081da616f2/wiki/reviews/review-2026-09-09-prompt-eval.md#L94), in Chinese).

**Stack.** Next.js, Zustand with localStorage, OpenAI-compatible or Anthropic APIs. Originally a Python back end.

**Maturity and evidence.** **Research prototype**, with an industrial deployment claimed in the paper: it powers learner modeling and path scheduling in Microsoft's AIEP platform, launched October 2024. **[paper]** The evidence is mostly automated, plus small human studies. **[paper]**

- GPT-4o-as-judge over 200 synthetic resume–job pairs.
- A 5-person preference study (30 goals).
- A 20-employee end-to-end study: goal–skill rating 4.6 ± 0.8; more than 80% reported better efficiency.
- No learning-outcome measurement.

**Reusable for Moko.**

- Learner-edit-wins conflict handling for asynchronous profile refreshes.
- Refreshing the profile only when a session completes. This fits Moko's "extra calls only on triggering events" budget.
- A profile-driven learner simulator for the evaluation design.
- **Anti-patterns for Moko:**
  - One LLM call rewrites the whole profile with no provenance.
  - Prompts that tell the model to assume missing facts.
  - Mastery is reported by the model.
  - "Behavioral patterns" and "motivational triggers" sit close to the personality profiling Moko has ruled out.

## 3. DeepTutor (HKU Data Intelligence Lab)

**What it does.** A large, fast-moving open-source "lifelong personalized tutoring" app: chat, RAG over knowledge bases, Books, Reading, video lessons, IM "Partners", and **Mastery Paths** (guided learning with outlines, study and review modes, and spaced review) ([README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)). v1.7.5 was released on 2026-12-03. Paper: [arXiv:2604.26962](https://arxiv.org/abs/2604.26962), "DeepTutor: Towards Agentic Personalized Tutoring" (v3, July 2026).

**Architecture.** **[code]**

- One agent loop ("engine") with mutable _modes_ (`outline` / `study` / `review`). All mastery tools are mounted on every turn, and each tool checks the current mode **when it is called**, not when it is mounted. The module docstring explains why: the mode can change mid-turn, and the tool result then carries the new mode's instructions ([capabilities/mastery/mode.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/capabilities/mastery/mode.py)).
- Personas are account-level `PERSONA.md` files (presets: `teacher`, `peer`, `research-assistant`). Exactly one is injected verbatim into the system prompt per turn ([services/persona/service.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/persona/service.py), [teacher/PERSONA.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/persona/presets/teacher/PERSONA.md)).

**Learner model.** There are three separate layers. **[code]**

1. **Mastery: pure functions, no LLM.**
   - `compute_mastery` is recency-weighted accuracy over the last 5 attempts, capped at 0.5 after one attempt and 0.8 after two ([learning/mastery.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/learning/mastery.py)).
   - `policy.py` gates each objective by **knowledge type**. `memory` and `procedure` need a score of 0.9. `concept` and `design` are gated _qualitatively_, by a Feynman-style explanation the tutor judges. `next_objective` keeps returning the same objective until it is mastered ([learning/policy.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/learning/policy.py#L150)).
   - Learners can edit review-interval templates per knowledge type ([learning/review_strategy.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/learning/review_strategy.py)).
2. **Path-scoped `LearnerProfile`** ([learning/models.py#L645](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/learning/models.py#L645)).
   - Free-text intake fields, documented as "the things only the learner knows": `prior_knowledge`, `target_level`, `time_budget`, `preferences`, `notes`.
   - `teaching_strategy: "probe_first" | "teach_first"`.
   - `teaching_preferences` and `teaching_observations`: keyed records carrying `session_id`, `turn_id` and `updated_at`.
   - An empty field means "never asked", so the tutor simply asks.
3. **Account-level memory** ([services/memory/](https://github.com/HKUDS/DeepTutor/tree/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/memory)).
   - L1 is an append-only trace of raw events. L2 and L3 are Markdown documents in which every bullet carries footnote citations to its sources (`chat:…`, `notebook:…`) and a stable entry id ([document.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/memory/document.py)).
   - L3 has four slots: `recent`, `profile`, `scope`, `preferences`.
   - An LLM consolidator runs `update`, `audit` and `dedup` modes. The audit checks lines against raw evidence.
   - A runtime guard drops L3 entries that use banned absolutes ("deeply", "mastered", "expert in", "passionate", …) unless they appear inside a learner quote ([consolidator/guards.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/memory/consolidator/guards.py#L24)).

**Strategy selection and state update: the teaching-feedback mechanism.** This is the core of [learning/teaching.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/learning/teaching.py). **[code]**

- The tutor may attach `teaching_updates` to its normal `mastery_profile` tool call ([capabilities/mastery/tools.py#L2902](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/capabilities/mastery/tools.py#L2902)). That call is guarded by a `path_revision` optimistic-concurrency token.
- `parse_teaching_updates` and `apply_teaching_updates` enforce these rules:
  - 1–6 operations per batch, each key at most once.
  - Every `evidence` string must be a **literal quote from the current learner message**, compared after normalization.
  - A **preference** requires `basis: "learner_report"` ("a preference requires an explicit learner request").
  - An **observation** must reference a `knowledge_point_id` in the current path. It carries `strategy` and `outcome ∈ {unknown, helped, not_helped}`. A non-`unknown` outcome requires both the strategy and learner evidence. `basis: "tentative"` marks a hypothesis.
  - Hard caps of 6 preferences and 12 observations. Over the cap, the tutor must remove obsolete entries.
  - The validator "never infers understanding or awards mastery".
- On each turn, `teaching_guidance()` returns all preferences, but only the **3 most recent observations for the current objective**, together with fixed guidance text: "Honor the learner's current explicit request over older preferences… Tentative notes are hypotheses; unknown does not mean understood… Repeated confusion or not_helped calls for a concrete change in explanation."
- The mastery-loop prompt adds: "Do not label a learner globally from one difficulty" and "The learner may inspect, correct or remove these notes through conversation" ([mastery_loop.yaml#L107](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/capabilities/mastery/prompts/en/mastery_loop.yaml#L107)).

**Stack.** Python (FastAPI), a Next.js web front end, a desktop app, a CLI, many retrieval back ends (LightRAG, PageIndex, FAISS), and any provider. More than 1,000 test files. **[code]**

**Maturity and evidence.** **Production-grade open-source product.** It ships frequent desktop and Docker releases and has a large user community, but no published outcome data from real learners. The paper reports +10.8% on personalized-tutoring metrics in **TutorBench**, a benchmark that uses an LLM student simulator driven by learner profiles across five university domains. It also reports +29.4% on general agentic reasoning across five backbone models. The arXiv page describes no real-learner study. **[paper]**

**Reusable for Moko.** Almost all of the teaching-feedback layer:

- Evidence-quoted preferences, objective-local strategy/outcome observations, caps, and per-turn retrieval of only the relevant notes.
- The fixed precedence text: current request > fresh preferences > older notes.
- The explicit "no mastery credit" boundary.
- Citations on memory lines plus a ban on absolutes.
- Checking mode or tool permission when a tool is called.

## 4. Mr. Ranedeer

**What it does.** A single, very long GPT-4 system prompt ("v2.7 Reboot"). It acts as a tutor with learner-set configuration dials and slash commands (`/plan`, `/start`, `/test`, `/continue`, `/config`) ([Mr_Ranedeer.txt](https://github.com/JushBJJ/Mr.-Ranedeer-AI-Tutor/blob/ea29bcf196d28e70eb31100d00b108ebbacceb96/Mr_Ranedeer.txt), [Config Guide](https://github.com/JushBJJ/Mr.-Ranedeer-AI-Tutor/blob/ea29bcf196d28e70eb31100d00b108ebbacceb96/Guides/Config%20Guide.md)). The README now begins with "# DISCONTINUED". **[code]**

**Architecture, learner model and strategy.**

- The "learner model" is a block called `[Student Configuration]` with Depth, Learning-Style, Communication-Style (e.g. Socratic), Tone-Style, Reasoning-Framework, Emojis and Language.
- The learner sets these dials. The prompt's pseudo-functions read them when planning a prerequisite curriculum (0.x) and a main curriculum (1.x).
- There is no persisted state, evidence or update loop. Everything lives in the chat context. **[code]**

**Maturity and evidence.** **Concept** (prompt only, discontinued). There is no evaluation beyond user screenshots. The "Learning-Style" dial assumes learning styles, which have weak research support. **[inference]**

**Reusable for Moko.** Only the idea of a learner-visible, learner-editable set of a few named teaching dials, plus explicit commands to override the plan. This matches Moko's "learner can override the policy" preference. Little else transfers.

## 5. SocraticLM (USTC / iFLYTEK; NeurIPS 2024 Spotlight)

**What it does.** A ChatGLM3-6B model fine-tuned for Socratic math tutoring. A Qwen2.5-Math-7B version is published on [Hugging Face](https://huggingface.co/CogBase-USTC/SocraticLM). It comes with the **SocraTeach** dataset ([README](https://github.com/Ljyustc/SocraticLM/blob/824eee381ca623162ecbb379c05abae433f28511/README.md), [paper PDF](https://proceedings.neurips.cc/paper_files/paper/2024/file/9bae399d1f34b8650351c1bd3692aeae-Paper-Conference.pdf)).

**Architecture.**

- The _Dean–Teacher–Student_ multi-agent pipeline is a **data-generation** architecture, not a runtime one. **[paper]**
- A Teacher agent guides through "step-by-step guiding questions" derived from the solution's sub-steps. A Student agent simulates one of **six student types** (cognitive states). A Dean agent judges and corrects the teacher's turns.
- The repo contains only the fine-tuning code and data. **[code]**

**Learner model.** None at runtime.

- In the data, each student turn is tagged with a `user_type`.
- The single-turn set is organized by four kinds of student response: `irrelevant`, `question`, `incorrect`, `correct`. **[code]**: I inspected `SocraTeach_multi.json` and its record keys are `question`, `analysis`, `answer`, `steps`, `dialogues`.

**Strategy.** Learned implicitly from the data: the model asks the next guiding sub-question, then responds to whichever of the four response kinds comes back.

**Maturity and evidence.** **Research prototype.** It reports more than 12% better teaching performance than GPT-4, on a five-dimension pedagogy evaluation the authors designed. **[paper]** No learning outcomes with real students.

**Reusable for Moko.**

- Moko will not fine-tune. Two parts still transfer:
  - **Decompose the prepared solution into guiding sub-questions.** Moko could ask `propose_practice_problem` to return these alongside the Prepared solution.
  - **Classify each learner reply** as irrelevant, question, incorrect or correct before responding.
- The six simulated student types are a ready-made basis for the evaluation persona set.

## 6. MathDial (ETH Zürich; EMNLP 2023 Findings)

**What it does.** A dataset of 2,861 one-to-one tutoring dialogues. Real teachers tutor an LLM that plays a 7th-grader with a seeded misconception and an incorrect solution. It ships with a harness for evaluating interactive tutoring ([README](https://github.com/eth-nlped/mathdial/blob/600350952cf11f9d7e745df059b4e5723b34aa6e/README.md), [arXiv:2305.14536](https://arxiv.org/abs/2305.14536)).

**Architecture and abstractions.** **[code]**

- Teacher turns are labelled with a teacher-move taxonomy (e.g. `(focus)`, `(probing)`, `(telling)`, `(generic)`) inside the conversation string.
- Teachers annotate whether the student self-corrected, including the value "Yes, but I had to reveal the answer".
- The `interactivetutoring/` package pairs a teacher model with an LLM **student simulator** ([students.py](https://github.com/eth-nlped/mathdial/blob/600350952cf11f9d7e745df059b4e5723b34aa6e/interactivetutoring/students.py)). The simulator's prompt says the student "thinks their answer is correct. Only when the teacher provides several good reasoning questions… understands the problem."
- The harness scores **Success@k** (the student reaches the answer within k turns) and **Telling@k** (the teacher said the answer before the student did) ([evaluate.py](https://github.com/eth-nlped/mathdial/blob/600350952cf11f9d7e745df059b4e5723b34aa6e/interactivetutoring/evaluate.py)).
- There is also a Qwen2.5-1.5B SFT script.

**Learner model.** A static `student_profile` per dialogue (misconception-based). No runtime update.

**Maturity and evidence.** **Research prototype** (dataset plus benchmark). The paper's finding is that LLMs solve these problems well but tutor badly: they give incorrect feedback or reveal solutions too early. **[paper/README]**

**Reusable for Moko.** The Success@k / Telling@k trade-off is the most transferable _evaluation_ idea in this survey. It maps directly onto Moko's Prepared solution leak risk and the Independent vs Assisted attempt distinction. The misconception-seeded student simulator is another reusable piece.

## 7. Tutor CoPilot and Bridge (Stanford; NAACL 2024 and RCT)

**What they do.**

- **Bridge** ([arXiv:2310.10648](https://arxiv.org/abs/2310.10648)) uses cognitive task analysis to turn expert tutors' thinking into a **decision-making model for remediation**: before writing a response, the expert identifies (A) the student's **error**, (B) a **remediation strategy** and (C) an **intention**. **[paper]**
  - Feeding expert decisions to GPT-4 made responses 76% more preferred.
  - Feeding _random_ decisions reduced quality by 97% relative to expert decisions. **[paper]**
- **Tutor CoPilot** ([arXiv:2410.03017](https://arxiv.org/abs/2410.03017), v3 October 2026) is a human-in-the-loop system built on this model. **[paper]**
  - During a live chat session, a novice tutor clicks a button.
  - The system sends the last 10 messages (names replaced with placeholders by Edu-ConvoKit), the lesson topic and a chosen strategy to GPT-4.
  - It returns one suggestion per strategy. Strategies include worked example, minor correction, similar problem, simplify the question, affirm, encourage, and give solution.
  - The tutor edits, regenerates or picks among them.

**Learner model.** None persistent. The diagnosis is made per turn, from the recent context.

**Maturity and evidence.** **Production-pilot research.** A preregistered RCT with 900 tutors and 1,800 K-12 students. **[paper]**

- Exit-ticket mastery rose 4 percentage points (62% → 66%). For students of lower-rated tutors it rose 9 points.
- Cost was about $20 per tutor per year.
- Tutors used more guiding questions and gave away fewer answers.
- No significant effect on end-of-year MAP scores.
- Some suggestions were not grade-appropriate ("too smart").

**Reusable for Moko.** The three-part decision as an explicit, structured intermediate inside the teaching turn: _what is the learner's error or need → which strategy from a closed list → what is this turn trying to achieve_. The finding that random decisions cut quality by 97% argues that a _policy_ object matters only if it is conditioned on the current turn.

## 8. Khanmigo (Khan Academy)

**What it does.** A GPT-4-family (and since 2025 also Gemini-backed) tutor across Khan Academy content. **[blog]** It is closed source, so everything here comes from first-party write-ups.

- [How We Built AI Tutoring Tools](https://blog.khanacademy.org/how-we-built-ai-tutoring-tools) (2024-03-07): a prompt asks guiding questions toward a "learning edge" and supports a next step, but not the final answer.
- [How Khan Academy Is Building a Better AI Tutor: Our Most Recent Learnings](https://blog.khanacademy.org/?p=21314) (May 2026) is the most concrete source. **[blog]**

**Architecture (per the 2026 post).**

- A tutoring model plus a background **math agent** that checks calculations and expressions, behind a routing pre-check that decides whether checking is needed.
- The tutor receives structured Khan Academy **learning history**: recent attempts, demonstrated skill levels, and prerequisite progress.
- It also receives the in-session conversation, plus same-skill threads from the previous 24 hours.

**Learner model.** Khan Academy's existing skill and mastery system, summarized into the prompt. No LLM-maintained profile is described.

**Evaluation and evidence.** **Production** at very large scale, with continuous A/B testing: about 20 tests over more than 15M threads, October 2025 to April 2026.

- Primary metric: **next-item correctness without help**.
- Also tracked: automated ratings of cognitive engagement (passive / active / constructive).
- Guardrails: answer giveaways and math error rate.
- A change shipped only if its chance to win exceeded 0.95 with no guardrail harm.
- Results:
  - A summary of recent problem-solving gave +3.4% next-item correctness.
  - Surfacing unmastered prerequisites with a brief review gave +2.7%.
  - Conversation logs helped engagement (+5.09%) only after switching from JSON to **plain text** and adding the 24-hour same-skill threads.
  - Raw, hard-to-parse data had no measurable effect.
  - Restricting the math agent to checking the student's work, rather than solving the remaining steps, halved giveaways.
  - "No single improvement on its own produced a dramatic leap forward."

**Reusable for Moko.**

- Give the model short, structured, **plain-text summaries** of evidence, not raw transcripts or JSON.
- Pull same-topic recent context. This is the equivalent of Reused attempts.
- Restrict helper sub-calls to _checking the learner's work_.
- Treat leaks and giveaways as a guardrail metric that blocks shipping.

## 9. LearnLM (Google)

**What it does.** Gemini post-trained for "**pedagogical instruction following**". Instead of committing to one definition of pedagogy, the training and evaluation examples include system instructions that describe the pedagogy wanted in later turns. These can be hard constraints ("do not give away the answer", "if the user has answered 3 questions correctly, move to the next topic") or soft ones ("use a motivating tone"). This lets teachers or developers specify behaviour ([arXiv:2412.16429 v3](https://arxiv.org/abs/2412.16429)). **[paper]**

**Evaluation.**

- 49 scenarios. Pedagogy experts role-played learners for at least 10 turns, giving 2,360 conversations.
- About 3 expert raters per conversation pair, judged on a 29-question rubric (active learning, metacognition, curiosity…).
- Expert raters preferred LearnLM over GPT-4o by about 31%, over Claude 3.5 Sonnet by about 11%, and over Gemini 1.5 Pro by about 13%.
- The paper itself says role-playing experts are "imperfect proxies for students". The N values given in the text are inconsistent. **[paper]**

**Learner model.** None. The behaviour is set by the system instruction.

**Maturity.** **Production model capability** (in AI Studio and Gemini). The evaluation is expert preference, not learner outcomes.

**Reusable for Moko.**

- Treat the teaching policy as _system instructions with explicit hard vs. soft constraints_, rendered from a structured policy. The model is expected to follow them, not infer them.
- LearnLM's scenario format (learner persona + goal + context + system instruction, at least 10 turns, paired and blind comparison) is a ready template for Moko's planned static-vs-adaptive evaluation.

## 10. Outcome evidence on guardrails (context, not implementations)

- **Bastani et al., PNAS 122(26), 2025: "Generative AI without guardrails can harm learning".** [doi:10.1073/pnas.2422633122](https://doi.org/10.1073/pnas.2422633122), [SSRN](https://papers.ssrn.com/abstract=4895486). **[listing only]**
  - Nearly 1,000 high-school math students. "GPT Base" (a ChatGPT-like interface) was compared with "GPT Tutor" (prompts designed to safeguard learning).
  - Once access was removed, unrestricted access reduced grades by 17%. The GPT Tutor safeguards largely removed that harm.
- **Kestin et al., Scientific Reports, 2025: "AI tutoring outperforms in-class active learning".** [doi:10.1038/s41598-025-97652-6](https://doi.org/10.1038/s41598-025-97652-6). **[listing only]**
  - A crossover RCT with 194 Harvard physics students.
  - A prompt-engineered, scaffolded AI tutor matched to the in-class pedagogy gave median learning gains more than double those of the active-learning class, in less time.

**[inference]** These two results agree with Tutor CoPilot and Khanmigo. Where there is outcome evidence, the benefit comes from (a) withholding solutions and making the learner do the work, and (b) teaching structure designed by experts. None of these studies attributes gains to a rich, LLM-inferred learner profile.

---

## Comparative table

| System                 | Maturity                                         | Learner model                                                                                     | Who writes it / when                                                  | Strategy / persona selection                                                        | Extra model calls                                 | Evidence of learning effect                                  |
| ---------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------ |
| OATutor                | Production ITS; LLM chat is a research prototype | Per-KC BKT (fixed 0.1 params); 6 KB chat summary with fixed fields                                | App on first attempt; LLM compaction every 12 exchanges               | Lowest-mastery problem; prompt file per course and variant; help-penalty modes      | Compaction; optional reveal judge                 | CHI '23 and PLOS ONE (LLM hints)                             |
| GenMentor              | Research prototype (AIEP deployment claimed)     | LLM JSON profile: cognitive status, preferences, behaviour                                        | LLM rewrites the whole profile at session end; learner edit wins      | Profile pasted into content and tutor prompts; simulator critique                   | ~10 agents per goal and session                   | Auto-judge plus n=5 and n=20 user studies; no outcomes       |
| DeepTutor              | Production OSS                                   | Recency-weighted mastery; path `LearnerProfile` (intake + ≤6 prefs + ≤12 obs); cited L1→L3 memory | Tutor in its normal tool call (validated); consolidator in background | Mode-gated tools; one persona file; knowledge-type gates; probe-first / teach-first | None per turn for notes; background consolidation | TutorBench (simulated): +10.8%; no real-learner study        |
| Mr. Ranedeer           | Concept (discontinued)                           | Learner-set dials                                                                                 | Learner via `/config`                                                 | Dials plus commands in one prompt                                                   | None                                              | None                                                         |
| SocraticLM             | Research prototype (fine-tuned model)            | None at runtime; 6 student types in data                                                          | n/a                                                                   | Learned: guiding sub-questions; 4 response kinds                                    | n/a                                               | +12% over GPT-4 on an authors' 5-dimension rubric            |
| MathDial               | Research dataset and benchmark                   | Static misconception profile                                                                      | n/a                                                                   | Teacher-move taxonomy                                                               | Student simulator in eval                         | Success@k / Telling@k; LLMs tell too early                   |
| Tutor CoPilot / Bridge | Field-tested research                            | None; per-turn diagnosis                                                                          | Per request                                                           | Error → strategy → intention; tutor picks a strategy                                | One GPT-4 call per click                          | RCT: +4 pp mastery (+9 for weaker tutors)                    |
| Khanmigo               | Production                                       | Platform mastery plus attempt history, summarized                                                 | Platform                                                              | Prompted guiding questions; math-check agent                                        | Routed math agent                                 | A/B: +3.4% and +2.7% next-item correctness; giveaways halved |
| LearnLM                | Production model capability                      | None                                                                                              | n/a                                                                   | System instructions with hard / soft pedagogy constraints                           | None                                              | Expert preference: +31% vs GPT-4o                            |

---

## Three ideas most worth borrowing for Moko

Moko's constraints (from the map): the sidecar owns the Learning record. A turn is one teaching call assembled by `buildTeachingSystemPrompt`, with mode-scoped learning tools. Ordinary turns make no extra provider calls. Facts are kept separate from inferences, with provenance. Demonstrated knowledge stays in attempts. There is no personality profiling. Learners can inspect, correct and override.

1. **Teaching notes written in the turn itself, checked by the sidecar, with evidence attached** (from DeepTutor's `teaching_updates`, plus GenMentor's learner-edit-wins rule).
   - Add an optional `teaching_updates`-style argument to an existing learning tool, or a cheap `note_teaching` tool, available in `normal` and `help` modes. Writing notes then costs no extra provider call.
   - The sidecar validates each note:
     - a learner-stated _preference_ or fact must quote the current learner message literally;
     - an _observation_ must be scoped to the current Project or Standalone chat and record `strategy` plus `outcome ∈ {unknown, helped, not_helped}`, and is `tentative` unless the learner said so;
     - keys are stable, counts are capped (e.g. 6 and 12), and each note carries `turn_id`, timestamp and the model that wrote it.
   - Only the most relevant 2–3 observations are fed back per turn.
   - These notes never touch Focus claims or count as Learning evidence. This keeps the baseline decision that misconceptions stay tied to attempts.
   - Inspect and correct reuse the append-only Correction pattern.
   - The global learner profile holds only learner-quoted preferences and facts. Observations stay scoped to the Project or Standalone chat.
2. **A teaching policy built around an explicit decision step, rendered as short plain text** (from Bridge / Tutor CoPilot, LearnLM, Khanmigo and DeepTutor's knowledge types).
   - Represent the versioned policy as data:
     - a closed **strategy vocabulary** (worked example, probe first, minor correction, simpler sub-problem, analogy, check question…);
     - **hard constraints** (never reveal the Prepared solution; one step per turn in `help` mode) and **soft constraints** (tone, pacing, "quiz me first");
     - defaults per _kind of content_ (recall vs procedure vs concept vs design).
   - Render the policy into the system prompt as a short plain-text section, since Khan found plain text beat JSON.
   - Ask the turn to reason (silently or in a tool argument) through _learner need → strategy → intention_ before replying.
   - The persona is a rendering of the policy's soft constraints over a stable tutor constitution, not a separate free-form character.
3. **Evaluation that measures help and leaks, not just preference** (from MathDial, OATutor, Khanmigo, GenMentor, DeepTutor's TutorBench, SocraticLM and LearnLM).
   - Score the designed static-vs-adaptive suite with:
     - **Telling@k vs Success@k** per practice problem;
     - an **answer-reveal judge**, as in OATutor's `AnswerReveal` mode, applied to transcripts, which also audits Independent vs Assisted classification;
     - Khan-style guardrail metrics (giveaways, factual errors) that veto shipping.
   - Drive it with **profile-based simulated learners**: SocraticLM's six student types and MathDial's misconception-seeded students, including one nontechnical case. Use paired, blind, at-least-10-turn conversations in the LearnLM scenario format.
   - Never let the model _report_ progress. GenMentor's own evaluation shows that number is unstable.

**Things not to copy.**

- GenMentor's "make reasonable assumptions" profiling and its behavioural or motivational fields (personality-adjacent and without provenance).
- OATutor and DeepTutor mastery scores and gates, which conflict with the "no mastery level" baseline.
- Mr. Ranedeer's learning-style dials.

## Gaps and open threads

- **No system here shows that an LLM-maintained learner profile improves learning outcomes.** The outcome evidence (Tutor CoPilot, Khanmigo, Bastani, Kestin) comes from expert-structured pedagogy, guardrails and platform-measured attempt history.
- DeepTutor's teaching-feedback layer is recent and was read statically. How often the model writes valid notes, and how often the validator rejects them, is unobserved.
- The full texts of Bastani et al. and Kestin et al. were not accessible (HTTP 403 or a bot check). Only their abstract-level claims are used.
- Not surveyed (in scope for a follow-up if needed): Ruffle&Riley, CodeHelp, pyKT/knowledge-tracing libraries, Eedi, and Duolingo Max.
