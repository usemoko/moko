# bench

Performance probes for startup and streaming. Plain Node scripts plus one Vitest file; nothing here ships.

```sh
pnpm bench                      # every probe (~2 min)
pnpm bench size stream          # only the gated probes (~55 s; also the lefthook pre-push job)
pnpm bench boot --runs 15       # more samples for a timing probe
pnpm bench boot --agent dev     # time packages/agent/dist instead of the staged bundle
pnpm bench stream --deltas 400  # longer stream (counts scale linearly; params differ from baseline, so no gating)
pnpm bench --json               # machine output
pnpm bench boot webview --strict  # also fail on timings >50 % worse than baseline
pnpm bench --update             # record the current values in bench/baseline.json
```

The table shows `metric  baseline  current  delta  status`. Status is `ok`, `improved`, `REGRESSED`, `new` (not in the baseline), `info` (timing without `--strict`, or report-only), or `params differ` (the probe ran with different `--deltas`/`--messages` than the baseline). The command exits 1 when a probe fails or a gated metric regresses.

## Gating

| kind  | metrics                                                              | rule                                                                           |
| ----- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| size  | `gui.*` bytes, `agent-bundle.*`                                      | fails above baseline + 1 %                                                     |
| count | `stream.open.*`, `stream.deltas.*`, `stream.done.*`                  | fails above baseline (exact)                                                   |
| time  | `boot.*`, `contract.*`, `webview.*`, `store.*`, `*.render`, `*.wall` | printed only; with `--strict`, fails above baseline + 50 % (and + 5 ms for ms) |
| info  | `gui.*.chunks`, `stream.send.*`                                      | printed only                                                                   |

Timing depends on the machine and its load, so compare timing probes against a run on the same machine, not against the checked-in baseline.

`--strict` turns timings into gates. Every time metric is lower-is-better, including the byte-valued ones (`webview.heap`, `boot.rss.median`), so "worse" always means larger. The threshold is loose on purpose: back-to-back runs on one idle machine move single timings by 10 to 30 %, a busy machine or a different one moves them far more, and the 5 ms floor keeps the 1 to 2 ms `store.*` timings from failing on jitter. Use it for a before/after check on one machine with a baseline you recorded there. It is not in the pre-push hook, which stays on `size stream`: those are deterministic (bytes and counts), so a failure there always means the code changed, while a timing gate would fail pushes whenever the laptop was busy or the checked-in baseline came from another machine.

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

**webview** serves the production build from the size probe over local HTTP and loads it in headless Chromium (Playwright from `gui`), faking `__TAURI_INTERNALS__.invoke` and the sidecar routes like `gui/test/browser` does (signed in, three chats, one project, so home renders its full layout). Median of `--runs` (default 5) browser contexts after one warm-up.

Home is ready when React has mounted it: the `Message` textbox is present and enabled and `<html>` no longer has `data-prerendered` (the static pre-painted home from `index.html` has the same textbox before any JS runs). A MutationObserver installed before the page loads reports that moment through a Playwright binding, which samples CDP `Performance.getMetrics` straight away, so idle work and the animated home canvas after ready stay out of the counters.

- `webview.fcp`: first-contentful-paint, cold (empty storage).
- `webview.home-ready`: until home is ready, cold.
- `webview.script` / `webview.task`: CDP `ScriptDuration` / `TaskDuration` up to home-ready, cold.
- `webview.heap`: JS heap used at home-ready, cold.
- `webview.prepaint.fcp` / `webview.prepaint.home-ready`: in the same context, after the app has saved its pre-painted home to localStorage (a key starting with `moko.home-prepaint` or `moko:shell`; polled for up to 5 s), a reload, which paints from it. Skipped with a note when the pre-paint is never saved or the reload did not paint from it.

The browser is launched with `--enable-gpu --ignore-gpu-blocklist --use-angle=gl` so WebGL (the home ASCII field) runs on the real GPU; headless Chromium's default SwiftShader costs tens of ms per frame on the CPU. The note line names the WebGL renderer. If the GPU launch fails or still gives a software renderer, the probe falls back to the default launch and says so; those numbers are not comparable with GPU runs.

Chromium is not the app's WebView (WebKitGTK on Linux, WKWebView on macOS), so use it for before/after comparisons only. If the Playwright Chromium build is missing the probe is skipped with the install command rather than downloading it.
