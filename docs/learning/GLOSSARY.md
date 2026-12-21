# Learning

The terms Moko uses for the learner's experience of learning and practice.

## Language

**Project**:
A space for pursuing a learning goal across conversations, with a shared record of learning activity and **learning evidence**.
_Avoid_: Workspace

**Suggested path**:
A **Project**'s direction toward its goal: one to five ordered steps, each naming something the learner will be able to do or show, plus one next step. A learner who chooses to set a direction gets a graph of **Milestones** instead, each building on the ones before it, with steps only for the near milestones and one suggested next. A suggestion only: it never blocks or gates the learner, and the learner can edit it at any time. It carries no status; a step is never marked done or mastered.
_Avoid_: Curriculum, syllabus, roadmap

**Milestone**:
A node in a **Suggested path**'s graph naming something the learner will be able to do or show, with the **Concept tags** it covers and the milestones it builds on. Only the near milestones are broken into steps. It is never marked mastered.
_Avoid_: Module, chapter, unit, lesson

**Shown**:
Said of a **Milestone** when every **Concept tag** it names is **Demonstrated**. It is computed from attempts, so it can lapse when later attempts go partial, and it is never a claim of mastery.
_Avoid_: done, complete, mastered

**Moved on**:
A learner's own mark that they are past a **Milestone**. It counts toward what is offered next but is never **Learning evidence**; when the milestone isn't **Shown**, both are displayed side by side.
_Avoid_: skipped, completed, checked off

**Available**:
Said of a **Milestone** when every milestone it builds on is **Shown** or **Moved on**. Milestones that aren't available stay open to the learner; nothing is locked.
_Avoid_: unlocked, open

**Suggested next**:
The one **Milestone** a **Suggested path** points the learner to now, and the only one broken into steps ahead of time. When it becomes **Shown** or **Moved on**, the learner picks the next from the **Available** milestones, with one preselected.
_Avoid_: current lesson, active milestone, next up

**Step kind**:
What a step of a **Milestone** asks the learner to do: Practice (**Practice problems** on a concept), Read (a chat ending in one recall question, marked only by the learner), Build (one stage of a small tested version of a mechanism) or Design (pseudocode or a design discussion). Only Practice and Build steps produce **Learning evidence**.
_Avoid_: Lesson, exercise type, activity

**Milestone source**:
A paper, post or official doc that anchors a **Milestone**, linked only after Moko fetched and verified it, and kept with its title, author and date so it outlives the link.
_Avoid_: Resource, reading list, reference

**Path revision**:
A change to a **Suggested path** that the tutor proposes and the learner accepts or dismisses. Nothing changes until the learner accepts, and every change to the path, by learner or tutor, is kept in the path's history.
_Avoid_: Re-planning, Adaptation

**Project progress**:
An account of what a learner has demonstrated toward a **Project**’s current goal, grounded in **learning evidence** and bounded by the problems attempted and the help received.

**Standalone chat**:
A conversation outside a **Project** with its own learning and practice history.

**Project source**:
Material the learner adds to a **Project** for reuse across its conversations and practice.

**Project folder**:
A folder on the learner's machine holding their own code, attached to a **Project** so the tutor can read it but never change or run it.
_Avoid_: Workspace, repo source, codebase

**Repo mode**:
Teaching in a **Project** with a **Project folder**: the tutor reads the folder, plans the work as steps and poses each step as a **Practice problem**, and the learner writes the code. Once the Project has a set direction, the steps are the Build steps of the **Suggested next** instead of ones the tutor plans in chat. Each step's attempt is an **Independent attempt** or **Assisted attempt** like any other.
_Avoid_: Agent mode, pair programming, coding mode

**Grounded turn**:
A learning request that sends relevant excerpts from **Project sources** to a **Provider account** permitted to receive them.
_Avoid_: Source-grounded request, RAG turn

**Grounding confirmation**:
A learner's recorded approval for a **Project** to send relevant **Project source** excerpts to a specific **Eligible provider account** before their first **Grounded turn** to that account.
_Avoid_: Source consent, account confirmation

**General help**:
A response to a **Project** learning request that sends no **Project source** excerpts or **Reused attempts** to the **Selected provider account**.
_Avoid_: Ungrounded turn, source-free answer

**Provider account**:
A learner-owned subscription sign-in or API key used to request a model turn.
_Avoid_: Login, credential, billing account

**Eligible provider account**:
A **Provider account** verified to receive excerpts from **Project sources**.
_Avoid_: Supported account, grounding account

**Selected provider account**:
The one **Provider account** that receives the learner's next model turn, chosen app-wide rather than per **Project** or chat.
_Avoid_: Project provider, current Project's account

**Focus**:
The surface for returning to learning and attempting fresh problems, scoped to one **Project** or one **Standalone chat**.
_Avoid_: Dashboard, practice mode

**Focus recap**:
A short dated account of where the learner left off in a **Project** or **Standalone chat**, with claims cited to attempts in scope and at most one optional next step.
_Avoid_: Mastery summary, progress score

**Independent attempt**:
A learner's submitted response to a fresh problem before receiving a hint about how to solve it or seeing its solution. Prior teaching and clarification of the problem's assumptions are compatible with an independent attempt.

**Assisted attempt**:
A learner's submitted response after receiving a hint about how to solve the problem.

**Practice problem**:
A fresh problem opened in **Focus** by the learner, with a hidden **Prepared solution** until they submit a response or reveal it.
_Avoid_: quiz item, exercise card

**Prepared solution**:
The solution the teaching model supplies with a **Practice problem**, kept out of Focus reads, SSE frames, and outbound model requests while the problem is active or left, and available after submit or reveal.
_Avoid_: answer key (client-owned), spoiler text

**Code version**:
The learner's code as sent from the code editor, numbered per chat (v1, v2, …). It is an ordinary chat message, never an attempt and never **learning evidence**.
_Avoid_: attempt, submission

**Code note**:
The tutor's short note pinned to a line range of a **Code version**: a mistake, something that could be better, a question, or one thing done well. It points and nudges but never contains the fix, and it is never **learning evidence**.
_Avoid_: hint, review comment

**Problem format**:
The shape a **Practice problem** is posed in: worked example, Parsons problem (reorder the given lines), completion problem (fill the blanks in a partial solution), or blank problem. It is derived per **Concept tag** by fixed rules from the tag's guidance level and attempts.
_Avoid_: problem type, difficulty

**Hint**:
Help with how to solve a **Practice problem**, shown only if the learner accepts the offer. Receiving a hint before submission makes the response an **Assisted attempt**.

**Clarification**:
Help understanding what a **Practice problem** asks or assumes, without teaching how to solve it. A clarification does not change whether an attempt is independent.

**Learning evidence**:
An observation about how a learner handled a specific problem, grounded in their submitted response and the help they received.

**Reused attempt**:
A submitted attempt from another **Project** that is relevant to the current goal. It keeps its original help classification and corrections, and is labelled with the **Project** it came from.

**Correction**:
An append-only record that references earlier **feedback** on an attempt when that feedback was wrong. The original feedback stays; later recaps, inspect views, and turn excerpts show the correction alongside it, including after a model switch.
_Avoid_: rewritten feedback, feedback edit

**Learning record**:
The durable product state of learning activity the sidecar keeps for the learner — **Project**s, Standalone chats, messages, practice, and teaching check state — projected to the client and never owned there.
_Avoid_: conversation store, chat history (client-owned), session log

**Tutor constitution**:
The fixed rules Moko teaches by in every **Project** and **Standalone chat**. Its hard rules hold no matter what. Its waivable principles can be set aside only by the learner, never by a **Teaching policy**.
_Avoid_: system prompt, base persona

**Teaching policy**:
The adjustable settings for how Moko teaches in a **Project** or **Standalone chat**, kept within the **Tutor constitution**. It starts as a default policy and changes only when there is evidence to cite, or when the learner sets it.
_Avoid_: teaching style, persona

**Teaching dial**:
One adjustable setting of a **Teaching policy**, such as guidance level, sequence, hint start, questioning or depth. It has a short ordered set of levels and can differ per **Concept tag**.
_Avoid_: knob, parameter, strategy

**Learner override**:
A **Teaching dial** level the learner chose to keep, for a whole **Project** or **Standalone chat** or for one **Concept tag**. It wins over generated and adapted levels until the learner removes it, and only a learner override can pick a level that waives part of the **Tutor constitution**.
_Avoid_: preference, setting, waiver flag

**Learner profile**:
A small set of learner-visible facts and preferences about the learner, shared across every **Project** and **Standalone chat** and used to pitch and frame teaching, and through **Stated entries** to set **Teaching dial** levels. It is never **learning evidence**. Its entries go to the **Selected provider account** with every model turn without a separate confirmation, unless the learner pauses the profile.
_Avoid_: learner model, user profile, persona

**Stated entry**:
A **Learner profile** entry the learner said or wrote themselves: their background, how they like explanations, or interests to draw examples from. One can also set a **Teaching dial** level that applies in every **Project** and **Standalone chat**.
_Avoid_: self-assessment, declared skill

**Observed entry**:
A **Learner profile** entry Moko inferred across conversations: how teaching lands for the learner, or background worded as familiarity, never as a level. Each one cites the attempts or messages it rests on and carries a confidence.
_Avoid_: inferred skill, learner label, misconception

**Scope state**:
What the attempts and **Corrections** in one **Project** or **Standalone chat** show, grouped by **Concept tag** and computed from them whenever needed. It lists cited facts, never verdicts about the learner.
_Avoid_: learner model, mastery state, knowledge state

**Concept tag**:
A short name for a concept a **Practice problem** or check question exercises, drawn from a list kept per **Project** or **Standalone chat**. It describes the problem, never the learner.
_Avoid_: skill, knowledge component, topic label

**Attempt outcome**:
How a submitted attempt went, recorded with its feedback as solved, partial or not yet, with an optional note on the misconception it showed. A **Correction** can amend it. On a problem with tests, the latest **Test run** caps it and the feedback can only lower it with a misconception note.
_Avoid_: score, grade, correctness

**Test run**:
One run of a submitted attempt's code against its **Practice problem**'s tests on the learner's own toolchain. Runs are appended, and only the latest counts. A run that could not start because setup is unfinished is unavailable and never counts against the learner.
_Avoid_: grading, judge, execution result

**Prediction check**:
A check question that shows a short program and asks what it prints. The learner commits to a prediction before Moko runs the program on their own toolchain. A fixed rule compares the prediction with the real output and records the check as answered or missed. It is never a **Practice problem** attempt, and the model never sees the output before the learner predicts.
_Avoid_: quiz, code-tracing exercise, output question

**Adaptation**:
A one-step change to a **Teaching dial** for one **Concept tag**, made by fixed rules when the attempts on that tag reach a **Sticking point** or show the concept **Demonstrated**. It never picks a level only the learner can choose and never moves a dial the learner has set.
_Avoid_: personalisation, re-planning, policy update

**Sticking point**:
A **Concept tag** where at least two of the latest three attempts in this **Project** or **Standalone chat** ended partial or not yet. It is a fact about recent attempts that adds support, never a label on the learner.
_Avoid_: weakness, struggle, gap

**Return offer**:
An offer in the **Focus recap** to try a fresh problem on a **Concept tag** that is still a **Sticking point** after the learner has moved on to other work. It is derived from recent attempts, has no date and is never due; only the learner starts it.
_Avoid_: review, reminder, due item, spaced repetition schedule

**Demonstrated**:
Said of a **Concept tag** whose latest two attempts in this **Project** or **Standalone chat** were both Independent and solved. It is enough to reduce support by one step, and it is never a claim of mastery.
_Avoid_: mastered, learned, known

**Sibling chat**:
Another chat in the same **Project** as the one being read. Whether the tutor can read it depends on whether it was held with the same model account or the learner allowed sharing chats across accounts.
_Avoid_: related chat, other conversation

**Chat card**:
A short summary of one chat, rebuilt from its raw messages once the chat has gone idle, never from the previous card. It records which account built it, and is only built when that account may read the whole chat.
_Avoid_: chat summary, chat memory

**Thread**:
A label on a chat that groups it with other chats in its **Project** about the same aim. A chat with no label is unsorted. There is no Thread record, only the label.
_Avoid_: topic, folder, conversation
