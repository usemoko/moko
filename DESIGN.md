# Moko UI design

## Components

- **Use the primitives in `@moko/ui/components/*` whenever they cover the control.** Compose them for feature-specific UI.
  <!-- 2026-12-03: "we should always be using components from @platform/ui/" -->
- **Open each page section with `SectionHeader`** (overline title plus an optional trailing action). Don't hand-write `text-overline` headings.
- **Build clickable rows from `Item` and clickable cards from `Card`, passing `render={<button type="button" />}`.** Build chips from `Badge variant="outline"` the same way. These primitives own the hover, focus, and border treatment, so don't restyle them per feature.
- **Give every clickable element a pointer cursor.** The base layer in `globals.css` covers native and ARIA controls; primitives use `cursor-pointer`, never `cursor-default`.
  <!-- 2026-12-10: "cursor pointer on every clickable element" -->

## Theme

- **Colors come from palettes in `platform/ui/src/styles/globals.css`.** Each palette (`default`, `obsidian`, `gruvbox`, `kanagawa`, `claude`) sets twelve base tokens for light and dark under `[data-palette]`; every other token (popover, sidebar, ring, charts, ...) derives from those in `:root`. Use semantic tokens only, never raw hex in components.
  - `default` is neutral zinc with a blue `--primary`.
  - `--primary` is the one brand color: links, switches, focus rings, selection, `IconTile tone="accent"`. Filled buttons are neutral gray (`--secondary`), never `--primary`.
    <!-- 2026-12-11: "i prefer the grey ones" --> `--accent` is the neutral hover/highlight fill for menu items, not a brand color.
  - Users pick the palette and mode (System/Light/Dark) independently in Settings › Appearance; they persist as `moko.palette` and `moko.theme`.
  - To add a palette, add its light and dark blocks with all twelve base tokens and an entry in `PALETTES` in `gui/src/lib/theme.ts`.
  - System font stack only; headings use weight 600. Elevation is a surface step plus a 1px border; only floating overlays cast a shadow.
  <!-- 2026-12-10: "default dark with blue accent as main and then add themes to the settings" -->

## Surfaces

- **Keep the shared `--radius` at `0.5rem`.** The derived scale gives 4px (`rounded-sm`), 6px (`rounded-md`), 8px (`rounded-lg`), and 12px (`rounded-xl`). Prefer `sm`–`lg` for rows, cards, and menus, and `xl` for the composer and dialogs. Reserve `rounded-full` for toggles, avatars, and icon buttons.
  <!-- 2026-12-10: Obsidian rework, which replaced the earlier 0.75rem radius -->

- **The app shell uses the inset layout.** The sidebar sits on `--sidebar`, and the main canvas is an `xl` card on `--background` with a 1px border and an 8px gap (desktop only).
- **Composer pickers are ghost chips.** Each shows an optional muted 14px icon, a label, an optional muted secondary value (e.g. reasoning level) and a muted 14px chevron.
- **Decoration is ASCII.** Home draws `AsciiField` behind the canvas: a monospace noise field in `--primary`, faded out toward the top so content stays readable. It drifts at 12fps, stays still under reduced motion or a software WebGL renderer, and is `aria-hidden`. The small monospace owl (`AsciiMark`) sits above the greeting at `text-muted-foreground/40`, hidden below `sm`. Don't add other illustrations or backgrounds.
  <!-- 2026-12-11: borrowed from a Lunal mockup, ASCII instead of dither dots -->

- **Settings tabs use `SettingsSection` and `SettingsCard`/`SettingsRow`** (`gui/src/components/settings/settings-section.tsx`). Each section has a `text-heading` title, a muted `text-ui` description, then a bordered card of rows with the label on the left and the control on the right. Don't use overline headings or 15px body text in Settings.
- **Empty states are dashed cards, not bare actions.** The sidebar shows a dashed "+ New Project" or "+ New Chat" card when the group is empty. An empty Home centers the owl, greeting and composer, with a 2×2 grid of suggested prompts (goals above, questions below).
  <!-- 2026-12-11: Settings/Home/sidebar redesign -->

## Motion

- **Animate with Motion (`motion/react`) through `gui/src/lib/motion.tsx`.** Use its easing curves, `transition` presets, `Stagger`/`Rise` for entrances, `listItemMotion` for rows that are added or removed (inside `AnimatePresence initial={false}`), and `fadeSwap` for text that changes. `AppMotion` sets `reducedMotion="user"` for the whole app. Don't add CSS keyframes or one-off curves. Base UI popover and dialog transitions stay in CSS.
- **Loop compositor-only effects with the Web Animations API only when they must not re-render React.** This is the one exception to the Motion rule, and `ShimmerText` is the example. The effect may animate only `transform` and `opacity`. It stays still under reduced motion, read with Motion's `useReducedMotion`, and its effect cancels every animation on unmount.
  <!-- 2026-12-16: keep WAAPI for the shimmer after the perf review -->
- **The dock composer has `layoutId="dock-composer"` with a fixed `layoutDependency`**, so it glides between Home and chat but doesn't re-animate while you type.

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

- **Use the six-step type scale:** 11px overline, 12px meta, 13px ui, 15px body and heading, 20px title, 28px display. In the GUI use the `text-overline`, `text-meta`, `text-ui`, `text-body`, `text-heading`, `text-title` and `text-display` utilities. In `@moko/ui`, `--text-xs` is mapped to 13px for controls and `--text-sm`/`--text-base` to 15px for headings and prose. Don't add other sizes.
  <!-- 2026-12-10: "font sizes are super uneven across the app, fix that" -->

- **When truncating versioned file or model names in pickers, keep the distinguishing suffix visible and make the full name available.**
  <!-- 2026-12-03: "fix all" after the composer stress test -->

## Checks

- `pnpm lint:ui:theme` checks the base radius and shared overlay corners.
- `pnpm lint:ui:components` finds GUI controls that bypass shared primitives.
- `pnpm --filter @moko/gui test` includes composer feedback and keyboard submission checks.
- Install Chromium with `pnpm --filter @moko/gui exec playwright install chromium`. Run `pnpm --filter @moko/gui test:browser` for picker motion, hover scrolling, and label truncation.
