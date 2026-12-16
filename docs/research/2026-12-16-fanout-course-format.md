# fanout's course format: what to borrow for layered Suggested paths

**Date:** 2026-12-16
**Question:** The learner wants the layered **Suggested path** UI (map #195, ticket #196) to look like fanout's course format. What is fanout, how does it lay out a course (hierarchy, progress view, current position and next action, assessment or placement), and which parts clash with Moko's Tutor constitution?
**Method:** Fetched fanout.sh's public pages on 2026-12-16 and read the strings and logic in its public client bundles (`/assets/*.js`). Logged-in screens were not seen. Their text and behaviour come from the bundle code, not screenshots. Moko context: `docs/learning/GLOSSARY.md`, `packages/learning/src/tutor-constitution.ts` at `325f6e9`.
**Verification legend:** ✅ read from a first-party fanout page or bundle this session · 💭 inference.

---

## TL;DR

- **"fanout" is fanout.sh**, a paid web platform for technical self-study (AI research, system design, ML math, inference engineering, AI engineering). Its tagline is "Mapped technical learning across AI research, system design, and ML math." ✅ The other "Fanout" (fanout.io, a realtime push service now part of Fastly) has no courses, so it can't be the one meant. 💭
- **Hierarchy:** course → numbered **chapters** (modules) → numbered **lessons / units**, e.g. `01.07`. Chapters are grouped into a few **stages**, and some are marked **Optional branch**. The Roadmap view puts every chapter on one vertical ordered path, starting with a "Start here" flag and ending with "End of the course path". ✅
- **Current position and next action:** one unit carries a "**Next on your path**" tag. A per-course panel offers "**Continue: ⟨title⟩**" and shows "Last finished: ⟨title⟩ · ⟨time⟩". Clicking a unit opens a side sheet with "Place in the path: Lesson 3 of 9 in ⟨chapter⟩", plus "Suggested previous" and "Up next". ✅
- **Progress is learner-marked completion only.** A "Mark complete" / "Mark as read" pill (undoable) drives everything. That covers check marks, "N of M complete" per chapter and per course, progress bars with a percent, a "course completion percentage", day streaks and a week activity strip. ✅
- **No placement or diagnostic.** Every learner starts at "Start here". The only assessment is a `quiz` item kind and hands-on labs. Nothing found suggests a quiz result moves a learner's position or unlocks anything. ✅ / 💭
- **Clashes with Moko:** completion percentages and progress bars break "Never claim … percentages". Streaks clash with Moko's calm register. Chapter "complete" check marks treat reading as done, which the glossary rules out ("a step is never marked done or mastered"). A Pro lock icon on units has no Moko meaning.
- **What to borrow:** the vertical numbered path with chapter headers and an optional-branch style, one "Next on your path" marker, a "Continue: ⟨next step⟩" call to action, the "Place in the path / Suggested previous / Up next" sheet, and copy saying the path is a suggestion ("Continue down the map when you're ready"). Replace counts and percentages with evidence-grounded wording.

---

## 1. What fanout is

| Fact                                                                                                                                                                                    | Source                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Site: `https://fanout.sh/`. Home heading: "Mapped technical learning across AI research, system design, and ML math."                                                                   | ✅ https://fanout.sh/                                   |
| Courses open today: AI Research, System Design, ML Math, Inference Engineering, AI Engineering. "Launching next: build a robot arm, reinforcement learning, LLM training, diffusion, …" | ✅ https://fanout.sh/courses                            |
| Also offers Labs, Daily papers, Math Decoder, a "Topography" knowledge graph (`/knowledge-graph`) and per-course **Roadmaps** (`/roadmaps`)                                             | ✅ site nav                                             |
| Freemium: "Each has free lessons". Pro (monthly / quarterly / annual / lifetime) unlocks the whole catalogue. Compute-backed labs use credits.                                          | ✅ https://fanout.sh/courses, https://fanout.sh/pricing |
| Built as a React SPA on Supabase auth. Progress is stored per account ("Sign in to track progress").                                                                                    | ✅ `/assets/main-*.js`, `MarkCompletePill-*.js`         |

Other candidates: fanout.io / Pushpin, a realtime HTTP and WebSocket push service acquired by Fastly, has no course format. Directory listings (moge.ai, toolify.ai) all point at fanout.sh. fanout.sh is therefore almost certainly the one meant. 💭

## 2. Course hierarchy

**Course overview page** (server-rendered, public):

- Course → **Modules** (numbered `01`–`18`) → **lessons** (numbered `MM.LL`). ✅
  - AI Research: "12 modules, 108 lessons", e.g. `01 Math Fundamentals · 15 lessons` → `01.02 Derivatives`. ✅ https://fanout.sh/ai/overview
  - System Design: 18 modules, from `01 Foundations` to `18 Engineering case studies`. Module 01 goes `01.01 Requirements clarification` … `01.13 When not to add infrastructure`. ✅ https://fanout.sh/system/overview
  - Inference Engineering: lesson ids are `CC-LL`, e.g. `01-01 Choose & Download an Open Model`. Some units are labs, e.g. `00-09 Lab — Build Your Inference Engineering Setup`. ✅ https://fanout.sh/inference-eng
- Each overview has two parts. A "Curriculum structure" list shows each module with its lesson count as anchor links. A "Full curriculum" section follows, with each module's one-line description and lesson list. Lessons the visitor can't open have no link (they are Pro). ✅
- Lesson annotations appear inline, e.g. `02.06 Load balancers · with code` and `03.02 a key-value store on SQL · A design walkthrough you can build from.` ✅

**Roadmap page** (`/roadmaps/<course>`, client-rendered, `CourseRoadmaps-*.js`):

- The header shows `N chapters · M learning units · K optional` and an "Open course" button. ✅
- A search box, "Find a chapter or lesson", filters chapters ("3 of 18 chapters match. Show the full path"). ✅
- The path is a vertical `<ol>` of chapters between a "Start here" flag and an "End of the course path" chequered flag. ✅
- Each chapter row has:
  - a number badge `01`, which becomes a check mark when every unit is done (`aria-label "Chapter 3 complete"`)
  - a small **stage** label above the title. Stages group chapters, e.g. "Mathematical foundations", "Further practice" in ML Math, or System Design's "Learn the building blocks, then work through systems and company cases". Optional chapters show "**Optional branch**" instead.
  - the title, then `9 units · 4 complete`
  - a progress bar labelled `"⟨chapter⟩: 4 of 9 complete"`, shown once a unit is done
  - a description
  - for optional chapters: "Optional practice after ⟨previous chapter⟩. Return to ⟨next⟩ when you're ready." or "You can revisit it at any point. It does not change your course completion percentage."
  - a numbered list of units. Each shows its number or a check mark, its title, a "Next on your path" tag on exactly one unit, a lock for Pro units and a caret. ✅
- Unit kinds: `lesson, topic, system, video, quiz, lab, paper`, each with its own icon. ✅ `courseProgress-*.js`
- The roadmap index (`/roadmaps`) shows a card per course: icon, `N chapters · M units`, illustration, title and description. The footer reads "`X of Y complete`" or "Explore the roadmap", with a progress bar. Under the cards: "Completion carries over from your courses. Optional practice stays close to the main path." ✅

## 3. Current position and next action

- **"Next on your path"** tags one unit on the roadmap. The next unit is the first not-done unit after the **most recently completed** one, wrapping round to the start, and skipping Pro units for free users. So the position follows what the learner last did, not the first gap. ✅ `courseProgress-*.js` (`next` computed from `lastCompleted` index + 1)
- **Unit side sheet** (opens when a unit is clicked):
  - "⟨Kind⟩ · ⟨Chapter⟩" eyebrow, title and chapter description
  - "**Place in the path** — Lesson 3 of 9 in ⟨chapter⟩."
  - "Optional practice. Your main course progress is unchanged." where it applies
  - "Open lesson ↗" and a **Mark complete** pill
  - an "**In this chapter**" section with "Suggested previous lesson: ⟨title⟩" and "**Up next**: ⟨title⟩". At the chapter's end it says "This is the last lesson in this chapter. Continue down the map when you're ready." ✅ `CourseRoadmaps-*.js`
- **Course progress panel** (`CourseProgressPanel-*.js`), shown on course pages:
  - Empty: "Your progress — Nothing finished yet. Complete one quick lesson to start your streak. 0 of 108 lessons" with a "**Start: ⟨title⟩**" button.
  - Partial: "**12** of 108 lessons", a progress bar, a by-type split (`10/90 lessons · 2/5 labs`), "Last finished: ⟨title⟩ · 2 days ago" or "96 lessons to go.", and a "**Continue: ⟨title⟩ →**" button. When free lessons run out, "You have finished the free lessons. N more with Pro." becomes "Unlock the rest".
  - Below it: "**3-day streak**" or "No streak yet — finish something today", plus a 7-dot "This week" activity strip. ✅
- **Lesson bar** (`LessonBar-*.js`): "Mark as read", "Next" (with a lock if Pro), "Copy link to this lesson", "Jump to the video", "Course overview". ✅
- **Dashboard** (`DashboardPage-*.js`): "Track what you finish", "Current streak", "Total active days · Max streak", a yearly heatmap, and "Resume" / "Start with". ✅

## 4. Assessment and placement

- **No placement or diagnostic.** No placement, diagnostic or "skip ahead" flow exists in the public bundles or pages. Every roadmap begins at "Start here". Learners skip ahead by opening any unit. Nothing is gated except by Pro. ✅ (absence in `main-*.js` and the roadmap/progress chunks) / 💭
- **Completion is self-reported.** The `MarkCompletePill` states are "Mark complete", "Saving", "Completed. Click to undo" and "Couldn't save — try again". Progress counts nothing else. ✅
- **In-lesson practice is informal.** Lessons embed prompts such as "Try predicting: At x = −2 … should the output increase or decrease?" (https://fanout.sh/ai/lessons/math-fundamentals-derivatives). Inference lessons describe a "gate", e.g. checking the downloaded shard index (https://fanout.sh/inference-eng/curriculum/01-01). Labs ("See what the cache saves", "Experiment with the scheduler") are notebooks run locally. ✅ None of these record a result. 💭
- **A `quiz` unit kind exists** in the progress model. Whether quiz scores feed progress could not be checked without an account. 💭

## 5. Against Moko's Tutor constitution and glossary

Rules checked: "Never claim mastery levels, percentages, or review schedules" (`tutor-constitution.ts`). A **Suggested path** "never blocks or gates the learner … It carries no status; a step is never marked done or mastered" (`docs/learning/GLOSSARY.md`). The glossary text predates the layered-path amendment in #195, which settles "position is both derived from evidence and learner-marked".

| fanout element                                                                                              | Fit for Moko          | Why                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vertical numbered path, "Start here" → "End of the course path"                                             | **Borrow**            | Maps directly to Milestones (chapters) and near steps (units).                                                                                                                                                  |
| Stage label above chapter titles                                                                            | **Borrow (optional)** | Lets a long milestone outline group into phases. No status involved.                                                                                                                                            |
| "Optional branch" chapters that "stay close to the main path"                                               | **Borrow**            | Fits "a suggestion only". Detours are fine.                                                                                                                                                                     |
| One "Next on your path" marker; "Continue: ⟨next⟩" call to action                                           | **Borrow**            | The same as the existing **next step**. It launches chat or practice instead of a lesson page.                                                                                                                  |
| Side sheet: "Place in the path", "Suggested previous", "Up next", "Continue down the map when you're ready" | **Borrow**            | Gives position without judging. "Suggested" matches Moko's tone.                                                                                                                                                |
| Detailed units only where the course has them (all chapters fully expanded)                                 | **Differs**           | fanout expands every chapter. Moko's layered path expands only the near milestones, and later ones stay coarse until a **Path revision**.                                                                       |
| Learner-marked "Mark complete" with undo                                                                    | **Adapt**             | #195 wants learner-marked position plus evidence-derived position, with an intermediate state when they disagree. fanout has only the learner mark. Use wording that isn't "done" or "mastered", and keep undo. |
| Chapter check mark when all units are marked                                                                | **Adapt**             | A check mark reads as "done". Use a neutral "passed by" or "you've worked on this" mark, grounded in attempts.                                                                                                  |
| "N of M complete", progress bars, "course completion percentage", by-type counts                            | **Clash**             | Percentages are banned outright. Counts and bars imply a mastery measure. Say instead what evidence exists, e.g. "2 practice problems solved on this step".                                                     |
| Streaks, "finish something today", week strip, heatmap                                                      | **Clash (tone)**      | Not banned word for word, but streak pressure fights the calm register and "a skip is not a wrong answer".                                                                                                      |
| Pro locks, "Unlock the rest", "N more with Pro"                                                             | **N/A**               | Moko has no paywalled content.                                                                                                                                                                                  |
| No placement, everyone starts at "Start here"                                                               | **Moko goes further** | #195 adds a short diagnostic before the first path. fanout has no precedent to copy here.                                                                                                                       |
| "Next" = first unfinished unit after the last finished one                                                  | **Consider**          | A cheap rule for "where you are" that follows recent activity. Moko could apply the same idea to the latest Learning evidence. 💭                                                                               |

## 6. Sources

- https://fanout.sh/ , /courses , /pricing , /roadmaps , /roadmaps/system-design (meta description)
- https://fanout.sh/ai/overview , /system/overview , /inference-eng (course overviews)
- https://fanout.sh/ai/lessons/math-fundamentals-derivatives , /system/archive/b-tree , /inference-eng/curriculum/01-01 (lesson pages)
- Public client bundles at https://fanout.sh/assets/ as served 2026-12-16 (hashed filenames change on deploy): `CourseRoadmaps-CMy-ra6B.js`, `CourseProgressPanel-BuxeT6pm.js`, `courseProgress-BshmglSx.js`, `MarkCompletePill-BTGd16kf.js`, `LessonBar-CKv5Tsuk.js`, `DashboardPage-DE4LPo1m.js`, `lessonPractice-STMppcz0.js`
- Directory listings used only to identify the site: https://moge.ai/product/fanout , https://www.toolify.ai/tool/fanout
- Screenshots: none captured. Roadmap and progress screens need an account and are client-rendered. The roadmap card art (`/assets/roadmaps/<slug>.webp`) is decorative and shows no layout.
