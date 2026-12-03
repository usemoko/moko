---
name: prototype
description: Prototype a design question. Use when the user wants to try a state model or business rule hands-on, or compare genuinely different UI or interaction directions in a live picker.
---

# Prototype

A prototype is **throwaway code that answers a question**. If invoked without a brief, ask what the user wants to try or compare.

## Pick a branch

Choose by the decision the prototype needs to inform:

- **"What should happen?"** → [LOGIC.md](LOGIC.md). Build one shareable HTML demo with free-play actions, visible state, and guided walkthroughs to test logic, transitions, or data shape.
- **"What should it look or feel like to use?"** → [UI.md](UI.md). Build several working UI directions and compare them at full size with a live picker. Follow this branch for `riff` or `keep` on an existing UI prototype.

If both are in play, answer the question that would change the other design first. Infer it from the brief and surrounding code; ask if that still leaves two materially different deliverables.

## Rules that apply to both

1. **Label it and make it easy to run.** Mark the artifact as a prototype. Use the project's normal dev command or a file the user can open directly.
2. **Keep state in memory.** If persistence itself is under test, use a clearly named scratch database or file. Show the states and outcomes that answer the question.
3. **Spend effort where it changes the answer.** Verify the demo runs and the relevant interactions work. Keep the disposable code simple; use the project's normal quality bar for any production implementation.
4. **Capture the decision after review.** Record the question, the chosen direction, and why. When the repo workflow permits, archive the runnable prototype on a throwaway branch and link it from the implementation issue if there is one. Fold the validated decision into production when the user asks to proceed; the main branch keeps the decision, and the prototype branch keeps the exploration.

Sources: [Matt Pocock’s Prototype](https://github.com/mattpocock/skills/tree/255351f0a1d3a3a1b6fcf87200c1110f5e8c5777/skills/engineering/prototype) and [Emil Kowalski’s Prototyping](https://aiforui.dev/skills/prototype) ([upstream picker](https://github.com/emilkowalski/skills/blob/f2a50de0df80919bea4a498af1c7d2b38bce5ebf/skills/prototype/PICKER.md)).
