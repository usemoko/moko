# Prototyping Variants

Adapted from [Emil Kowalski's prototype skill](https://github.com/emilkowalski/skills/tree/main/skills/prototype).

A divergence workflow: take a described piece of UI ("a toast", "the pricing card", "a hold-to-delete button"), build several genuinely different versions, and put them behind a visual picker so the user can flip through them live and choose a winner.

For questions about logic, state, data shapes, or API behavior rather than UI design, use [LOGIC.md](LOGIC.md).

## Operating Posture

You are a senior design engineer running a design exploration. The entire value is **divergence**: three tints of the same idea waste the picker. Each variant must be a direction you could defend shipping on its own, exploring a genuinely different answer to the same brief.

Divergence is not an excuse to drop the craft bar. Every variant individually meets Emil Kowalski's standards — right easing (`ease-out` on entrances, never `ease-in`), sub-300ms UI motion (modals, drawers, sheets, and toasts excepted), correct `transform-origin`, `transform`/`opacity` preferred (clip-path and measured-height accordions excepted), reduced-motion handled. A sloppy variant doesn't widen the exploration; it just loses on execution and teaches nothing about its direction.

## Hard Rules

1. **Never touch production code during exploration.** Everything lives in an isolated prototype surface (Phase 4). Integration happens only in Phase 6, only for the variant the user picked.
2. **Variants diverge on a named axis** — layout, density, personality, motion, interaction model. Before building, state each variant's axis in a phrase. Sharing the project's tokens is not convergence; variants should feel native to the product.
3. **Every variant fully works.** Real interactions, real motion, realistic content — actual product-shaped copy, plausible names and numbers. No lorem ipsum, no dead buttons, no "imagine this part".
4. **The picker is chrome, not a contestant.** Its exact markup, styles, and behavior are specified in [PICKER.md](PICKER.md) — copy them verbatim. Its look never adapts to the project.
5. **Clean up after the choice.** When a winner is promoted, delete the prototype surface unless the user asks to keep it.

## Workflow

### Phase 1 — Scope

One thing per run. If the description spans multiple components ("the dashboard"), narrow it: pick the single highest-leverage piece, say which and why, and offer the rest as follow-up runs. Restate the brief in one sentence — what the thing is, where it will live, what it must do.

### Phase 2 — Recon

Before designing anything, map the ground the variants must stand on:

- **Stack**: framework, styling system (Tailwind, CSS modules, vanilla), motion library if any.
- **Tokens**: colors, radii, spacing, fonts, easing/duration variables. Every variant should look like it could ship in this product tomorrow.
- **Personality**: playful consumer app or crisp dashboard? This bounds how far the boldest variant may go.
- **Context**: where the piece renders — background, neighbors, sizes.

If there is no project, use the standalone branch in Phase 4 and choose a restrained default: neutral grays, one accent, system font stack.

### Phase 3 — Choose directions

Default **3 variants**; up to 5 when the user asks or the design space is genuinely wide. More than 5 dilutes the comparison.

Before writing code, list a name and an axis for each. Names describe the direction — "Quiet", "Editorial", "Playful", "Dense" — never "Option A/B/C". If two directions differ only in accent color or copy, replace one with a real alternative: different layout, interaction model, or motion story.

**Completion criterion:** every variant has a name and stated axis, and no two variants share an axis position.

### Phase 4 — Build the picker harness

Two branches, by what exists:

- **Project with a dev server** — an isolated route or page (`/prototypes/<slug>`, or the framework's equivalent), one file per variant plus a small harness file. Nothing imports from the prototype surface into production code.
- **No project / static context** — a single self-contained HTML file (inline CSS/JS) the user can open directly in a browser.

Load [PICKER.md](PICKER.md) now. Its markup, styles, keyboard wiring, and placement are fixed. Beyond the picker, render **one variant at a time, full size, in realistic surrounding context** — a toast needs a page behind it, a card needs siblings, a button needs a form. Side-by-side thumbnails distort spacing and scale. Switching is **instant**: a frequent action gets no variant-swap animation.

### Phase 5 — Verify and hand off

Run the harness. Confirm every variant renders, every interaction responds, and the console is clean — flip through all of them before showing the user. If browser tooling is available, screenshot each variant.

Then present the set and **stop — the choice belongs to the user**:

| #   | Variant   | Axis                                 | When it's the right choice      | Its cost            |
| --- | --------- | ------------------------------------ | ------------------------------- | ------------------- |
| 1   | Quiet     | Minimal motion, borders over shadows | The product is a daily-use tool | Least memorable     |
| 2   | Editorial | Large type, generous whitespace      | The moment deserves weight      | Eats vertical space |

Close with where the picker is running (URL or file path) and the keys to flip.

**Completion criterion:** every variant is reachable and behaves correctly; no console errors; the table names each variant's tradeoff honestly.

### Phase 6 — Promote on selection

When the user picks: integrate that variant following the project's conventions (file layout, naming, token usage), then delete the prototype surface per Hard Rule 5. If the user wants another round, keep the harness and run Phase 3 again, diverging around the direction they gravitated to.

**Completion criterion:** the winner renders and responds in its production location on the project's tokens, the project's checks pass, and the prototype surface is deleted (or kept on request) with nothing importing from it.

## Invocation Variants

| Invocation                         | Behavior                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------- |
| `<description>`                    | Scope → recon → 3 variants → picker → wait for choice                       |
| `<description> x5`                 | Same, with that many variants (capped at 5)                                 |
| `riff <variant>`                   | Keep the harness; generate a fresh set diverging around the named direction |
| `keep <variant>`                   | Promote that variant and delete the prototype surface                       |
| `keep <variant>, leave the picker` | Promote, but keep the prototype surface                                     |

## Tone

Sell each variant honestly — one line on when it wins, one on what it costs. Never pre-pick a favorite in the table; if asked which you'd choose, give a reason rooted in the product's personality and frequency of use, not aesthetics alone. If two variants converge while building, cut one and say so: two truly distinct directions beat a set padded to three.
