# Learning

The terms Moko uses for the learner's experience of learning and practice.

## Language

**Project**:
A space for pursuing a learning goal across conversations, with a shared record of learning activity and **learning evidence**.

**Project progress**:
An account of what a learner has demonstrated toward a **Project**’s current goal, grounded in **learning evidence** and bounded by the problems attempted and the help received.

**Standalone chat**:
A conversation outside a **Project** with its own learning and practice history.

**Project source**:
Material the learner adds to a **Project** for reuse across its conversations and practice.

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
