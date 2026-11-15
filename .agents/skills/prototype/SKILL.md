---
name: prototype
description: Build a prototype to answer a design question. Use for UI exploration with multiple interactive variants, or to sanity-check logic, state models, data shapes, and APIs.
---

# Prototype

A prototype is **throwaway code that answers a question**. The question decides the shape.

## Pick a branch

Identify the question from the user's prompt and surrounding code. Load only the matching branch:

- **UI appearance, layout, motion, or interaction design** → [UI.md](UI.md), Emil Kowalski's workflow. Build genuinely different, fully working variants in an isolated prototype surface with his fixed visual picker. Wait for the user's selection before integrating the winner.
- **Other prototypes: logic, state transitions, data shapes, or API behavior** → [LOGIC.md](LOGIC.md), Matt Pocock's workflow. Build a single shareable HTML demo with free-play controls and guided walkthroughs. A demo having buttons does not make it a UI exploration; route by the question it answers.

If the request mixes UI and logic questions, ask which to explore first. If no question is provided, ask what the user wants to prototype. If the question is genuinely ambiguous and the user isn't reachable, choose the branch that best matches the surrounding code and state the assumption at the top of the prototype.

## Branch boundaries

Each branch owns its workflow, craft bar, and cleanup. Matt's minimal-polish and throwaway-branch archival rules apply to non-UI prototypes only. Emil's production-code isolation, polished variants, user selection, and prototype deletion rules apply to UI exploration only.

## Sources

- UI: [Emil Kowalski — prototype](https://github.com/emilkowalski/skills/tree/main/skills/prototype), including `PICKER.md`.
- Non-UI: [Matt Pocock — prototype](https://github.com/mattpocock/skills/tree/main/skills/engineering/prototype), including `LOGIC.md`.
