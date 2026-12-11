# Code notes point, nudge and explain, never fix

After the learner sends a **Code version** (ADR 0019), the tutor can pin **Code notes** to its lines with one tool, `annotate_code`. The question is how much a note may say, and what keeps it from becoming an answer or an unrecorded hint. Research note: `docs/research/2026-12-12-tutor-code-annotations.md`.

A note has a kind (`mistake`, `improve`, `question` or `good`), a line range, the text of its first line, a one-line nudge, an optional "why" and an optional docs link. There are at most five notes per version, most important first, and at most one `good`, which must name the technique done well. `question` is for when the tutor isn't sure something is wrong. There is no fix field. The sidecar validates every call inside the tool and refuses it with a fixed error, as ADR 0001 does for learning tools: the version must be this chat's latest, lines must be in range, the anchor text must match the first line after trimming, the nudge is at most 140 characters and the why at most 400, neither may hold fenced code or inline code over 40 characters, and a link must be https. A refused call gets one retry. Notes are stored only when the turn completes, like filing and Path revisions.

The nudge is as direct as the learner's `hint_start` dial: its current level text is rendered into the guidance, with no new dial. The guidance also says never to write corrected code in a note (the fix comes in chat if the learner asks for it), never to claim a note is fixed from the diff alone, and to refer to notes in prose as `[①]`. On the next send the tutor sees its earlier notes, which ones the learner dismissed, and which ones' lines changed.

Notes are off while a **Practice problem** is unfinished. `annotate_code` is not offered then, and the guidance says to offer a hint instead, so help on practice still goes through recorded hints and **Independence** stays honest.

## Considered options

- **A cap of three** (the research note's recommendation). Rejected for five: a learner's first send often has more than three real points, and the tutor still orders them by importance.
- **A fix or suggestion field, or a click-to-reveal fix.** If the field exists, the model fills it and the UI is asked to show it. Rejected; "just show me" goes through chat.
- **Notes allowed during practice.** They would be hints that never reach the attempt's help record. Rejected.
- **Prompt rules only.** Models flag false issues and leak fixes often enough that caps, anchors and code-block checks are enforced by Moko, not the prompt.

## Consequences

- Notes follow the learner's edits in the editor and dim when their own lines change. They freeze with their version when the learner sends again.
- Notes are chat content. Like Code versions, no Scope-state, Focus, Independence or reuse query reads them, and they are never **learning evidence**.
- A wrong note is the main risk. The `question` kind and the never-claim-fixed rule are the hedges, and dismissals reach the tutor on the next send.
