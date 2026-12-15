# bench

Performance probes for startup and streaming. Plain Node scripts plus one Vitest file; nothing here ships.

```sh
pnpm bench                      # every probe (~2 min)
pnpm bench size stream          # only the gated probes (~55 s; also the lefthook pre-push job)
pnpm bench boot --runs 15       # more samples for a timing probe
pnpm bench boot --agent dev     # time packages/agent/dist instead of the staged bundle
pnpm bench stream --deltas 400  # longer stream (counts scale linearly; params differ from baseline, so no gating)
pnpm bench --json               # machine output
pnpm bench --update             # record the current values in bench/baseline.json
```

The table shows `metric  baseline  current  delta  status`. Status is `ok`, `improved`, `REGRESSED`, `new` (not in the baseline), `info` (timing or report-only), or `params differ` (the probe ran with different `--deltas`/`--messages` than the baseline). The command exits 1 when a probe fails or a gated metric regresses.

## Gating

| kind  | metrics                                                   | rule                         |
| ----- | --------------------------------------------------------- | ---------------------------- |
| size  | `gui.*` bytes, `agent-bundle.*`                           | fails above baseline + 1 %   |
| count | `stream.open.*`, `stream.deltas.*`, `stream.done.*`       | fails above baseline (exact) |
| time  | `boot.*`, `contract.*`, `webview.*`, `*.render`, `*.wall` | printed only                 |
| info  | `gui.*.chunks`, `stream.send.*`                           | printed only                 |

Timing depends on the machine and its load, so compare timing probes against a run on the same machine, not against the checked-in baseline.

When you land an improvement, run `pnpm bench --update` (or `pnpm bench <probe> --update`, which only rewrites that probe's entries) and commit `bench/baseline.json` with it.

## Probes

**size** builds the GUI with `vp build --manifest` into a temp dir (never `gui/dist`).

- `gui.entry.js(.gz)`: the chunk index.html loads as its module script.
- `gui.boot.js(.gz)`: the entry plus every chunk it imports statically (manifest `imports`, recursively), so everything parsed before first render.
- `gui.boot.css(.gz)`: CSS attached to those chunks.
- `gui.all.js`: all emitted JS, lazy chunks included.
- `agent-bundle.bytes` / `.files`: `crates/shell/agent-bundle` as it is on disk. The probe never stages it; run `pnpm stage:agent` first if you changed the agent. Skipped when the folder does not exist.

gzip is zlib's default level, as Vite's build report uses.

**boot** spawns the sidecar as the shell does (`node dist/local.js --managed`, stdin piped) and times spawn to the `"<port> <token>\n"` handshake. One run on an empty data dir (`boot.handshake.fresh-data`, includes the SQLite migrations), then `--runs` runs on that migrated dir (`median`, `p90`). `boot.rss.median` is VmRSS at handshake (Linux only). It uses `crates/shell/agent-bundle` (bundled node) when present, else `packages/agent/dist` with the current node; `--agent bundle|dev` forces one.

The sidecar never sees your real data: `HOME`, `XDG_DATA_HOME`, `LOCALAPPDATA`, `MOKO_LEARNING_STORE_PATH` and `MOKO_CREDENTIAL_STORE_PATH` all point into a temp dir that is deleted on exit.

**contract** times `await import()` of `packages/agent-contract/dist/index.js` and `packages/agent/dist/server.js` in a fresh node process per sample, with the same temp-dir environment. Rebuild with `pnpm --filter @moko/agent-contract build` / `pnpm build:agent` after changing them.

**stream** runs `bench/stream/stream.probe.tsx` under Vitest + jsdom with `bench/stream/vitest.config.ts` (the GUI test glob never picks it up). It renders the whole app at `/chat/<id>` against a fake sidecar, with a 50-message history (25 assistant replies rotating prose + table, a fenced code block, and display math), sends a message through the composer, then delivers `--deltas` deltas of an ~830-character reply (list, python code block, display math) one at a time through the real `onDelta` handler, then `onDone`.

Each phase reports five counts:

- `commits`: React commits under a `<Profiler>` around the router, so any render anywhere in the app.
- `markdown.history`: runs of the react-markdown pipeline (parse, remark/rehype plugins, render) whose source is one of the 50 history messages. Ideal during `deltas` is 0.
- `markdown.live`: pipeline runs for anything else, that is the streaming reply (and, in `done`, the finished reply).
- `codeblock.mounts`: `[data-slot="code-block"]` elements inserted into the DOM. A re-render keeps the element; a remount inserts a new one.
- `requests`: requests the fake sidecar received. The note line breaks them down by route per phase.

Phases: `open` (initial load and settle), `send` (composer to turn start; report-only because the "Thinking…" interval can tick), `deltas` (the streamed deltas), `done` (`onDone` plus the follow-up chat reload). `stream.deltas.render` is the Profiler's summed `actualDuration` and `stream.deltas.wall` the wall time of the delta loop, both in jsdom.

### Adapting the stream driver

The metric is "what the app re-does while one reply streams into a long chat". Only `bench/stream/driver.tsx` knows how the app is wired; the counting lives in `bench/stream/seams.ts` and the probe file. If you refactor the chat UI:

- **Props or state moved around (for example stream text lifted out of `ChatScreen` into a store):** nothing to change. The driver renders the real router and feeds deltas through `ChatHandlers.onDelta` from `streamChat`, which every refactor of the state path still has to consume.
- **`streamChat` renamed or its handler shape changed:** update the `vi.mock('../../gui/src/lib/chat', …)` in `stream.probe.tsx` and `streamTap` in `seams.ts` so the driver still receives the handlers object, and update `deliverDelta` / `finishReply` in `driver.tsx` to call the new names. One driver call must still deliver exactly one delta inside its own `act()`.
- **New requests on chat open:** the note line lists `fake sidecar had no route for: …`; add the route to `ROUTES` in `driver.tsx`.
- **Markdown no longer goes through `react-markdown`:** move the counting wrapper in `stream.probe.tsx` to whatever runs the parse, and keep calling `recordMarkdownRun(source)` once per pipeline run with the source text.
- **Code blocks no longer render `data-slot="code-block"`:** change `CODE_BLOCK` in `seams.ts`.
- **Composer labels changed:** `sendMessage` finds the `Message` textbox and the `Send` button by accessible name.

Keep the fixture (`bench/stream/fixture.ts`) unchanged unless you also re-record the baseline and say why, since the counts are only comparable on the same input.

**webview** serves the production build from the size probe over local HTTP and loads it in headless Chromium (Playwright from `gui`), faking `__TAURI_INTERNALS__.invoke` and the sidecar routes like `gui/test/browser` does. Median of `--runs` (default 5) cold browser contexts after one warm-up:

- `webview.fcp`: first-contentful-paint.
- `webview.home-ready`: until the home composer textbox is enabled.
- `webview.script` / `webview.task`: CDP `ScriptDuration` / `TaskDuration` up to that point.
- `webview.heap`: JS heap used.

Chromium is not the app's WebView (WebKitGTK on Linux, WKWebView on macOS), so use it for before/after comparisons only. If the Playwright Chromium build is missing the probe is skipped with the install command rather than downloading it.
