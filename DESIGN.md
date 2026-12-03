# Moko UI design

## Components

- **Use the primitives in `@moko/ui/components/*` whenever they cover the control.** Compose them for feature-specific UI.
  <!-- 2026-12-03: "we should always be using components from @platform/ui/" -->

## Theme

- **Use [Sandstone](https://tweakcn.com/themes/cmmi1ovml000404jlb6e44j42), as installed in `platform/ui/src/styles/globals.css`.** Use its semantic tokens and deviate only when the user explicitly asks.
  Why: Sandstone is the theme the user installed and asked to preserve.
  <!-- 2026-12-03: "I don't want anything other than my followed theme, unless I mention it explicitely" -->

## Surfaces

- **Keep the shared `--radius` at `0.75rem`.** This is Moko's override of Sandstone. Use its derived scale (`rounded-sm` through `rounded-4xl`) on exposed corners of surfaces such as dialogs, menus, popovers, and the composer.
  <!-- 2026-12-03: "I want like this, and 0.75 rem radius" -->

## Motion

- **Open and dismiss composer pickers immediately on keyboard input.** Reserve press scaling for pointer input and remove it under reduced motion.
  <!-- 2026-12-03: "fix all" after the composer motion review -->

## Interaction

- **Hover highlights suggestions without scrolling.** Arrow-key navigation brings the selected row into view.
  <!-- 2026-12-03: "fix all" after the composer motion review -->
- **When a composer action is blocked, show the reason as readable status text.** While reading files blocks Send, show the shared `Spinner` and expose the busy state with `aria-busy` and a descriptive label.
  <!-- 2026-12-03: "fix all" after the production composer review -->
- **When Enter normally sends, pressing Enter with an open suggestion list and no matches dismisses the list.** A subsequent Enter can send the draft.
  <!-- 2026-12-03: "fix all" after the composer stress test -->

## Typography

- **When truncating versioned file or model names in pickers, keep the distinguishing suffix visible and make the full name available.**
  <!-- 2026-12-03: "fix all" after the composer stress test -->

## Checks

- `pnpm lint:ui:theme` checks the base radius and shared overlay corners.
- `pnpm lint:ui:components` finds GUI controls that bypass shared primitives.
- `pnpm --filter @moko/gui test` includes composer feedback and keyboard submission checks.
- Install Chromium with `pnpm --filter @moko/gui exec playwright install chromium`. Run `pnpm --filter @moko/gui test:browser` for picker motion, hover scrolling, and label truncation.
