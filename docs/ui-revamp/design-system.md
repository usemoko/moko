# Moko Design System Plan

Status: proposal · Companion to [`revamp-plan.md`](./revamp-plan.md)

This defines the minimum system needed to build the revamp. It sets how the system is layered, what goes in each layer, and the rules that keep it small. It's a plan, not code.

## Guiding rules

| Rule        | In practice                                                                                                                                                                                              |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **KISS**    | Three layers and nothing more: tokens, primitives, patterns. There's no theming engine, no variant matrix, and no Storybook until there's a reason.                                                      |
| **DRY**     | Every value (color, radius, duration, easing) lives in one place, `globals.css`. Every repeated UI shape (claim row, citation chip) is one component.                                                    |
| **YAGNI**   | A pattern gets built only when **two or more screens in the revamp plan need it**. Anything used once stays local to its screen. Delete or leave unused primitives alone, and don't extend them.         |
| **Modular** | Each layer depends only on the layer below. Primitives know nothing about Moko's domain. Patterns know the domain's _shape_ (a claim, a citation) but not its data fetching. Screens own data and state. |

---

## 1. Layers

```
gui/src/routes/*            Screens: data, state, routing   (app)
        │ uses
gui/src/components/*        Patterns: Moko-specific UI      (app)
        │ uses
@moko/ui/components/*       Primitives: generic, no domain  (platform/ui)
        │ uses
@moko/ui/globals.css        Tokens: the only source of values
```

| Layer      | Lives in                             | May import                               | Must not                                         |
| ---------- | ------------------------------------ | ---------------------------------------- | ------------------------------------------------ |
| Tokens     | `platform/ui/src/styles/globals.css` | —                                        | contain component styles                         |
| Primitives | `platform/ui/src/components/`        | tokens, base-ui, `cn`, lucide            | know about Projects, chats, attempts; fetch data |
| Patterns   | `gui/src/components/`                | primitives, `@moko/agent-contract` types | fetch data, hold server state, read the router   |
| Screens    | `gui/src/routes/`                    | everything above, `gui/src/lib/*`        | hard-code colors, sizes or durations             |

**Promotion rule:** a pattern moves down into `@moko/ui` only if it loses all domain knowledge _and_ a second app needs it. Today there's one app, so nothing gets promoted.

---

## 2. Tokens

The token file is close to right. The work is **subtract, then add a few**.

### 2.1 Clean-up (DRY)

| Problem today                                                                                                   | Fix                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.dark` repeats non-color tokens (`--font-*`, `--radius`, `--spacing`, `--letter-spacing`, `--shadow-offset-*`) | Keep only colors and shadows in `.dark`. Everything else is defined once in `:root`.                                                                                 |
| `--radius` is declared in `:root`, `.dark` **and** `@theme`                                                     | Declare it once, in `:root`.                                                                                                                                         |
| Fonts are declared in `:root`, `.dark` and `@theme`                                                             | Declare them once, in `@theme`.                                                                                                                                      |
| Twelve shadow variables, plus `--shadow-x/-y/-blur/-spread/-opacity/-color` helpers that nothing reads          | Keep the **two** shadows the plan uses (`--shadow-sm` for popovers and menus, `--shadow-lg` for dialogs and the palette). Delete the rest after grepping for usages. |
| `--chart-1…5`                                                                                                   | Leave them alone, since no screen uses charts. Don't add more.                                                                                                       |
| `--sidebar-primary*`, `--sidebar-ring`                                                                          | Leave them, because shadcn's `sidebar` primitive expects them.                                                                                                       |

### 2.2 Changes

| Token               | From → To              | Why                                                                                                                                                                               |
| ------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--radius`          | `0.375rem` → `0.5rem`  | Gives rows and inputs 8px. Cards (`--radius-xl` = radius + 4px) get 12px, and the composer uses `--radius-2xl`. The existing scale derives the rest, so no new tokens are needed. |
| `--tracking-normal` | `-0.025em` → `-0.01em` | -0.025em is too tight for 15px DM Sans body copy. Headings can opt into `tracking-tight`.                                                                                         |

### 2.3 Additions (only these)

| Token                                | Value                                      | Used by                                         |
| ------------------------------------ | ------------------------------------------ | ----------------------------------------------- |
| `--ease-out`                         | `cubic-bezier(0.23, 1, 0.32, 1)`           | popovers, menus, dialogs, decision card, expand |
| `--ease-drawer`                      | `cubic-bezier(0.32, 0.72, 0, 1)`           | context panel                                   |
| `--duration-fast`                    | `150ms`                                    | popovers, menus, press, exits                   |
| `--duration-base`                    | `200ms`                                    | dialogs, expand, decision card                  |
| `--duration-panel`                   | `240ms`                                    | context panel                                   |
| `--measure`                          | `45rem` (720px)                            | main content column                             |
| `--warning` / `--warning-foreground` | derived from `--accent` (light/dark pairs) | eligibility callout, "Assisted", attention      |

Don't add a separate `--assisted` or `--next-step` color. The plan uses amber for one meaning only ("attention"), so `--accent` / `--warning` covers it. Add `--success` only if a screen needs it, and none does today.

### 2.4 Type scale

Define the type scale as **Tailwind utilities in `globals.css`** (`@utility`), not as components. There are seven roles, and each one is one class:

| Utility         | Spec                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `text-display`  | serif, 28/1.2                                                                                   |
| `text-title`    | serif, 22/1.3 (20 for the Practice statement, via `text-title` + `text-xl` override only there) |
| `text-heading`  | sans 600, 15/1.4                                                                                |
| `text-overline` | sans 500, 11/1.3, uppercase, +0.06em                                                            |
| `text-body`     | sans 400, 15/1.6                                                                                |
| `text-ui`       | sans 500, 13/1.4                                                                                |
| `text-meta`     | sans 400, 12/1.4, `muted-foreground`, tabular-nums                                              |

Use the utilities directly in JSX. Don't build `<Heading>` / `<Text>` wrapper components: they add an API, not value.

### 2.5 Motion defaults (global, once)

- Add a `prefers-reduced-motion: reduce` block in `globals.css` that zeroes transform transitions globally and leaves opacity alone.
- Primitives that animate (dialog, popover, dropdown, sheet, tooltip, toast) are edited **once** to read `--duration-*` / `--ease-*`. Screens never set durations.
- Add pressed feedback (`active:scale-[0.97]`) to the **`button` primitive's base class**, behind `motion-safe:`. That's one change instead of one per button.

---

## 3. Primitives (`@moko/ui`)

`@moko/ui` already ships about 60 shadcn/base-ui primitives, and the GUI uses 11 of them. **Don't add new primitives.** Use the ones that exist:

| Revamp need                                         | Existing primitive                                               | Notes                                                                                         |
| --------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| App shell, sidebar, collapse ⌘B                     | `sidebar`                                                        | It already handles collapse, the ⌘B shortcut and the mobile sheet. Don't hand-roll a sidebar. |
| Context panel                                       | `sheet` (side="right") at narrow widths; a plain `aside` at wide | Add no resizable panels (YAGNI).                                                              |
| Command palette                                     | `command`                                                        | No open/close animation (override in the primitive).                                          |
| Row menus, right-click menus                        | `dropdown-menu`, `context-menu`                                  |                                                                                               |
| Model chip, Get help menu, Reveal confirm           | `popover`                                                        |                                                                                               |
| Delete confirms                                     | `alert-dialog`                                                   | Deletes are hard deletes (revamp-plan §13).                                                   |
| Project create flow                                 | `dialog`                                                         |                                                                                               |
| Toasts                                              | `toast` (base-ui)                                                | Already present. **Don't add Sonner.**                                                        |
| Sidebar/list rows, source rows, account rows        | `item`                                                           |                                                                                               |
| Empty states                                        | `empty`                                                          |                                                                                               |
| Loading                                             | `skeleton`, `spinner`                                            |                                                                                               |
| Status pills, tags                                  | `badge`                                                          |                                                                                               |
| Callouts (eligibility, hint offer, practice banner) | `alert`                                                          | Add **one** `warning` variant. That's the only primitive change.                              |
| Messages                                            | `message`, `bubble`, `message-scroller`                          | `bubble` is for user messages. Assistant messages render without one.                         |
| Code in replies                                     | `code-block`                                                     |                                                                                               |
| Shortcuts                                           | `kbd`, `tooltip`                                                 |                                                                                               |
| Settings sub-nav, Project tabs                      | `tabs`                                                           |                                                                                               |
| Add-source tabs                                     | `tabs`                                                           |                                                                                               |
| Theme / send-key settings                           | `radio-group`, `switch`                                          |                                                                                               |
| Forms                                               | `field`, `input`, `textarea`, `input-group`                      |                                                                                               |
| Icons                                               | `lucide-react` (already a dependency)                            | 16px, `strokeWidth={1.5}`. Replace every glyph icon.                                          |

**Primitive edits, all of them:**

1. `button`: press scale in the base class.
2. `alert`: add a `warning` variant.
3. Animated primitives read the motion tokens (§2.5).
4. `command`: no enter/exit animation.

Leave the unused primitives (carousel, calendar, chart, input-otp, menubar, navigation-menu, pagination, slider…) untouched. Don't delete them in this effort either, because that's unrelated churn.

---

## 4. Patterns (`gui/src/components/`)

Each pattern below appears on **two or more** screens in the revamp plan. Everything not listed stays inside its screen.

| Pattern               | Built from                                  | Used on                                                     | Props shape (conceptual)                                                                                                                 |
| --------------------- | ------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `AppShell`            | `sidebar`, `header`, slot for context panel | every screen                                                | `sidebar`, `header`, `panel?`, `children`                                                                                                |
| `ViewHeader`          | breadcrumb + title + actions slot           | every screen                                                | `crumbs`, `title`, `actions?`, `tabs?`                                                                                                   |
| `Composer`            | `textarea`, `input-group`, `kbd`            | chat, Home, Project home                                    | `value`, `onSubmit`, `disabledReason?`, `attachment?`, `footerStart?` (grounding pill), `footerEnd?` (model chip), `streaming`, `onStop` |
| `ModelChip`           | `popover`, `item`                           | Composer, sidebar footer                                    | none (reads the app-wide selection)                                                                                                      |
| `DecisionCard`        | `alert`-like surface, key/value list        | chat (grounding, reuse, unavailable), Project Focus refresh | `title`, `rows: {label, value}[]`, `note?`, `primary`, `secondary?`, `children?` (eligible-account rows)                                 |
| `ClaimRow`            | `item`, `badge`, collapsible                | Project home, Chat Focus                                    | `claim`, `citations`, `onDiscuss?`, `onInspect`                                                                                          |
| `AttemptCard`         | `item`, `badge`                             | ClaimRow evidence, context panel                            | `attempt`, `originProject?`                                                                                                              |
| `ClassificationBadge` | `badge` + lucide glyph                      | ClaimRow, AttemptCard, Practice header                      | `kind: 'independent' \| 'assisted' \| 'uncertain'`                                                                                       |
| `CitationChip`        | `badge` + lucide glyph                      | chat messages, context panel                                | `source: {name, page?, kind}`, `onOpen`                                                                                                  |
| `NextStepCard`        | `card`                                      | Project home, Chat Focus, Home "Continue"                   | `text`, `action: {label, onClick}`                                                                                                       |
| `ContextPanel`        | `aside` / `sheet`                           | chat, Project home, Sources                                 | `title`, `onClose`, `children`                                                                                                           |
| `InlineError`         | `alert` (destructive) + retry               | chat turn, Focus, Sources, Practice                         | `message`, `onRetry?` (replaces `ChatError`)                                                                                             |
| `ProviderList`        | `item`, expanding rows                      | `/welcome`, Settings → Accounts                             | uses `lib/agent-auth` actions; replaces `AgentAuthSection`                                                                               |

Deliberately **not** patterns (used once, so they stay local):
Home greeting, Practice split layout, Sources dropzone, the Project-create stepper, the Settings sub-nav, and the hint-offer callout (it's just `alert` with the `warning` variant inside the chat screen).

### Pattern rules

- **Patterns are presentational.** Data comes in through props and events go out through callbacks. Fetching stays in the existing hooks (`use-focus-recap`, `use-project-focus-recap`, `use-agent-auth`, …) and routes.
- **One pattern per file,** named after the component (`scripts/check-file-names.mjs` enforces kebab-case).
- **No pattern takes a `className`-driven variant API.** If a pattern needs two looks, it's two call sites with different props, or it's two patterns.
- **Copy lives with the pattern** when it's fixed, like the consent wording in `DecisionCard`'s grounding variant, built by the screen from a small `groundingRows(payload)` helper in `lib/`, so the wording exists once.
- **Accessibility is baked into the pattern:** `ClassificationBadge` always renders text, `CitationChip` is a button, and `DecisionCard` takes focus on mount.

---

## 5. Folder layout (end state)

```
platform/ui/src/
  styles/globals.css        tokens, type utilities, reduced-motion
  components/*              primitives (4 edits, 0 additions)

gui/src/
  components/
    app-shell.tsx  view-header.tsx  context-panel.tsx
    composer.tsx   model-chip.tsx   decision-card.tsx
    claim-row.tsx  attempt-card.tsx classification-badge.tsx
    citation-chip.tsx next-step-card.tsx inline-error.tsx
    provider-list.tsx
    (existing hooks: use-*.ts stay)
  routes/
    __root.tsx                 AppShell
    home.tsx                   Home            (/)
    chat.tsx                   Chat            (/chat/:chatId, /p/:projectId/chat/:chatId)
    project.tsx                Project home    (/p/:projectId, tabs)
    project-sources.tsx        Sources         (/p/:projectId/sources[/:sourceId])
    focus.tsx                  Chat Focus      (/chat/:chatId/focus)
    practice.tsx               Practice        (…/practice/:problemId)
    settings.tsx  welcome.tsx

Routes stay code-defined with `createRoute`, as `router.tsx` does today, so file names stay kebab-case for `scripts/check-file-names.mjs`.
  lib/                         unchanged API clients + small view helpers
```

`routes/chat.tsx` (1,450 lines) gets **split by route**, not refactored in place. Each new route takes only the state it needs, and the flag soup (`showFocus`, `showSources`, `projectFocus`) disappears because the URL replaces it.

---

## 6. Build order

This matches revamp-plan §12. Each step is mergeable on its own.

1. **Tokens.** Do the §2.1 clean-up, the radius and tracking changes, the motion tokens, `--warning`, the type utilities and reduced motion. There are no visual regressions beyond the intended radius and tracking change.
2. **Primitive edits.** Make the four edits in §3.
3. **Shell and routing:** `AppShell`, `ViewHeader`, `ContextPanel`, the route split, and moving the sidebar onto the `sidebar` primitive.
4. **Chat patterns:** `Composer`, `ModelChip`, `CitationChip`, `InlineError`, `DecisionCard`.
5. **Learning patterns:** `ClassificationBadge`, `AttemptCard`, `ClaimRow`, `NextStepCard`.
6. **`ProviderList`** (welcome and settings).
7. Screens that only compose existing patterns: Home, Sources, Practice and the palette.

## 7. Guardrails

- **No raw values in `gui/`.** No hex or oklch colors, no `ms` durations, and no `cubic-bezier` outside `globals.css`. Rely on review for now; add a lint rule only if violations show up.
- **No new dependency** for something a primitive already does (toasts, menus, panels).
- **A third look means a refactor.** If a pattern grows a third visual variant, split it instead of adding a prop.
- **Tests target patterns through their accessible names,** which the existing `gui/test` style already does. The route split moves tests, it doesn't rewrite their assertions.
