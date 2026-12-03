# UI Prototype

Build several genuinely different answers to the same UI question. The user tries each at full size, then chooses a direction, combines pieces, or asks for another round.

## 1. Scope and choose directions

Write a one-sentence brief: what you're comparing, where it lives, and what it must do. Keep it to one surface or one coherent flow. Inspect the project's stack, tokens, components, and the UI around the target. Reuse the project's design system and realistic content; give every direction the same job and comparable data.

Default to **three variants**; respect an explicit count from two to five. Name each direction and the axis it explores: layout, hierarchy, density, interaction model, or motion. Each should be a plausible answer on its own. If two differ only in color or copy, replace one.

## 2. Build the preview

Choose where to mount it:

- **Isolated route (default):** Add a development-only throwaway route using the project's routing conventions, e.g. `/prototypes/<slug>`. Reuse the project's shell or representative neighbors so the UI can be judged at real density and scale. Keep prototype files separate from production imports.
- **In place:** Use an existing route when the user asks to compare there or when its live shell, data, or surrounding interaction is essential to the decision. Keep the normal route, loaders, and auth; swap only the previewed subtree. Require both development mode and explicit opt-in (e.g. `?prototype=<slug>&v=2`). With no opt-in or in production, render the normal page with no picker or prototype keyboard listeners.
- **Standalone:** If there's no runnable app to host the preview, build one self-contained HTML file with inline CSS and JS.

Render one variant at a time at its intended size. Make the interactions needed for the comparison work end to end with realistic copy and in-memory fixtures or stubs for writes. Reuse shared primitives without forcing the variants into the same layout. For UI craft, consult [Design Engineering](../emil-design-eng/SKILL.md) if available. When motion serves the brief, use responsive timing, appropriate origins, and reduced-motion behavior in each variant.

## 3. Add the picker

Use [Emil's picker](PICKER.md) as the spec for appearance and behavior, and adapt its wiring to the app's router. Keep the picker separate from the previewed UI. Switching is instant, selection is shareable and reload-stable via `?v=2`, and the picker provides click, number, and arrow controls plus replay when there is motion worth replaying. Preserve unrelated URL parameters.

## 4. Verify and hand it over

Run the preview. Try every variant and its interactions; check the picker controls, reload a selected variant, and check the console. For app previews, verify production doesn't expose the preview; for an in-place preview, also verify the route without opt-in. If browser tooling is available, capture a screenshot of each variant.

Give the user the live URL or file path, the run command if needed, and the picker shortcuts. Use a short comparison with one row per variant: number, name, what it explores, when it fits, and what it costs. Stop here for the user's choice.

## 5. Iterate or promote

- **`riff <variant>`**: Reuse the preview and picker; generate fresh directions around the named variant.
- **`keep <variant>`**: Integrate the chosen direction (or requested combination) into the real surface using production conventions. Run the relevant project checks. Capture the decision and prototype per [SKILL.md](SKILL.md), then remove the throwaway route or in-place gate, variants, and picker.
- **`keep <variant>, leave the picker`**: Promote the selected direction and retain the development-only preview.

Example: `/prototype compare three ways to add an account` or `/prototype try different layouts for settings x5`.
