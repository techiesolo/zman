# Phase 01 — Engine foundation + WebKit spike

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: none
- Docs/research: [research-02](research/research-02-quickjs-libs.md), decision record
  "Phase 0 spike"

## Overview
- Date: 2026-12-02
- Priority: high
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Load QuickJS (WASM) in a Web Worker under the app CSP, run a job with limits,
  chai and crypto-js loaded, console captured. Prove it in the real Ubuntu and macOS builds.

## Key insights
- CSP `script-src 'self'` blocks WASM; no `worker-src` → falls back to `script-src`
  (src-tauri/tauri.conf.json:25-34). `connect-src` is IPC only, so fetching the `.wasm` asset
  from `'self'` is blocked too.
- CSP is not applied under `npm run dev`; only a Tauri build proves it. Bundles are only built
  for `v*` tags (.github/workflows/build.yml:38).
- No worker/wasm config in vite.config.ts; `build.target: "safari15"` (WKWebView on macOS 13.3+
  and WebKitGTK 2.4x both support module workers and WASM).
- QuickJS limits are per runtime; isolation is by construction (guest global has nothing we
  don't inject) — research-02.
- Vitest runs in node (vite.config.ts:19-22); quickjs-emscripten runs in node, so the engine
  core is testable without a browser.

## Requirements
- R1: `runJob(module, job)` evaluates N scripts in one fresh runtime/context and returns
  `{ logs, errors, result }` — no handles leak (`ctx.dispose()` does not throw).
- R2: A script with `while(true){}` stops within the time limit (default 5 s) with error
  `"Script timed out after 5000 ms"`; next job runs normally.
- R3: A script allocating past the memory limit (default 64 MB) fails with an out-of-memory error.
- R4: Inside the guest, `typeof fetch`, `XMLHttpRequest`, `importScripts`, `setTimeout`,
  `__TAURI_INTERNALS__`, `require` (before phase 04), `process`, `globalThis.postMessage` are all
  `"undefined"`.
- R5: chai 4 `expect(1).to.equal(1)` passes and `expect(1).to.equal(2)` throws an
  `AssertionError` with message `expected 1 to equal 2`; `CryptoJS.HmacSHA256("a","k").toString()`
  equals the node `crypto` value.
- R6: `console.log/info/warn/error` lines are captured with level and stringified args.
- R7: A script error reports message and line number relative to that script.
- R8: In the browser the engine runs in a Web Worker; a job that does not answer within
  limit + 2 s gets the worker terminated and recreated, and the caller gets a timeout error.
- R9: In the Tauri build on Ubuntu and macOS, Settings shows "Script engine: ready (QuickJS
  0.32.0, NN ms)" after a self-test job.

## Architecture
```
main thread                         worker (src/script/worker.ts)
scriptClient.run(job) ──postMessage──▶ getModule() (once) ─▶ runJob(module, job)
      ◀── {id, outcome} ─────────────            │
 timeout watchdog → worker.terminate()           └ newRuntime(limits) → newContext →
                                                   eval prelude + vendor libs + scripts
```
- `src/script/engine.ts` (NEW, no DOM, node-testable):
  ```ts
  export interface EngineLimits { timeMs: number; memoryBytes: number; stackBytes: number }
  export interface ScriptSource { name: string; code: string }      // name e.g. "Collection: Shop"
  export interface EngineJob { scripts: ScriptSource[]; input: unknown; limits: EngineLimits }
  export interface LogLine { level: "log"|"info"|"warn"|"error"; text: string; script: string }
  export interface ScriptError { script: string; message: string; line?: number }
  export interface EngineOutcome { logs: LogLine[]; errors: ScriptError[]; output: unknown }
  export function runJob(module: QuickJSWASMModule, job: EngineJob): EngineOutcome
  ```
  `input` is JSON, exposed to the prelude as `__zmanInput` (string → `JSON.parse` in guest);
  guest calls host `__zmanEmit(json)` to set `output`. Phase 04 defines input/output shapes.
  Each script is wrapped `(function(){ <code>\n})()` and evaluated with filename = script name;
  a thrown error is recorded and the next script still runs.
- `src/script/vendor.ts` (NEW): `?raw` imports of `chai/chai.js` and `crypto-js/crypto-js.js`,
  plus a small UMD shim (`var module={exports:{}},exports=module.exports;` … then assign global).
- `src/script/module.ts` (NEW): `loadModule()` → `newQuickJSWASMModuleFromVariant(RELEASE_SYNC)`;
  if the default URL fetch is blocked, `newVariant(RELEASE_SYNC, { wasmModule })` compiled from
  bytes imported via `?url` (worker fetch is same-origin → needs `connect-src 'self'`) or
  inlined base64 (`?inline`) — pick whichever works under the CSP in step 9.
- `src/script/worker.ts` (NEW): message loop `{id, job}` → `{id, outcome}` / `{id, fatal}`.
- `src/script/client.ts` (NEW): `runScripts(job): Promise<EngineOutcome>`; lazily creates
  `new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })`; watchdog; queue
  (one job at a time per worker). Exposes `selfTest(): Promise<{ms, version}>`.
- CSP (tauri.conf.json): `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self'`,
  and, only if needed by the chosen WASM loading, `connect-src ipc: http://ipc.localhost 'self'`.

## Related code files
| File | Role | Change |
|---|---|---|
| `package.json` | deps | add `quickjs-emscripten-core@0.32.0`, `@jitl/quickjs-wasmfile-release-sync@0.32.0`, `chai@4.5.0`, `crypto-js@4.2.0` (exact versions) |
| `src-tauri/tauri.conf.json:25-34` | CSP | modify |
| `vite.config.ts` | worker format | modify: `worker: { format: "es" }` |
| `src/script/engine.ts` | engine core | NEW |
| `src/script/vendor.ts` | chai/crypto-js sources | NEW |
| `src/script/module.ts` | WASM loading | NEW |
| `src/script/worker.ts` | worker entry | NEW |
| `src/script/client.ts` | main-thread client | NEW |
| `src/components/dialogs/SettingsDialog.tsx` | self-test line | modify |
| `tests/engine.test.ts` | engine tests | NEW |

## Implementation steps
1. `npm install`, then add the four dependencies with exact versions. Justification: QuickJS is
   the sandbox (decision record); chai 4 and crypto-js are what Postman scripts call; all MIT.
2. Write `src/script/vendor.ts`; verify `chai/chai.js?raw` and `crypto-js/crypto-js.js?raw`
   resolve (package `exports`). If chai's `exports` blocks the subpath, import via
   `node_modules` relative path in `vite.config.ts` alias `@vendor-chai`.
3. Write `src/script/engine.ts` `runJob`: runtime with limits, interrupt via
   `shouldInterruptAfterDeadline`, `console` host functions, `__zmanInput`, `__zmanEmit`,
   delete nothing (guest has no host globals to begin with), evaluate vendor libs, wrap and eval
   each script, collect errors (map line: subtract wrapper offset), dispose everything in
   `finally`.
4. Write `tests/engine.test.ts` covering R1-R7 with the node loader (`loadModule()` works in
   node because the variant resolves the wasm path from `import.meta.url`).
5. Write `src/script/module.ts`, `worker.ts`, `client.ts` (R8). Watchdog = `limits.timeMs + 2000`.
6. Add `worker: { format: "es" }` to vite.config.ts; `npm run build`; confirm `dist/assets`
   contains the worker chunk and the `.wasm` (or an inlined variant).
7. Settings: "Script engine" row with a "Test" button → `selfTest()` → shows ready/ms or the error.
8. Update CSP in tauri.conf.json.
9. Browser check: `npm run dev`, Settings → Test shows ready. Then emulate the CSP: add the same
   policy as a `<meta http-equiv="Content-Security-Policy">` in a throwaway `index.html` copy in
   `vite preview` and confirm it still works in Chromium (Playwright) — catches `connect-src`
   issues before CI.
10. Native check: push `v1.2.0-alpha.1` (see plan open question 1), install on Ubuntu and macOS,
    Settings → Test. Record result in this file.

## Todo list
- [x] npm install + 4 deps pinned
- [x] vendor.ts (chai, crypto-js raw sources)
- [x] engine.ts runJob with limits, console, input/output, error lines
- [x] tests/engine.test.ts (R1-R7)
- [x] module.ts / worker.ts / client.ts + watchdog
- [x] vite worker config, build output checked
- [x] Settings self-test row
- [x] CSP updated
- [ ] CSP emulated in Chromium preview
- [ ] Native check Ubuntu + macOS recorded

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, new `tests/engine.test.ts` passing, 0 failing
- [x] `npm run build` exits 0; `ls dist/assets` shows a worker chunk; total added size < 2 MB
- [ ] Chromium with the production CSP as meta tag: Settings → Test shows "ready"
- [ ] Ubuntu build and macOS build: Settings → Test shows "ready" (manual, recorded here)
- [x] Self-test job time < 150 ms warm on the dev machine (measure; informs phase 04 caching)

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| WASM blocked in WebKitGTK/WKWebView despite `'wasm-unsafe-eval'` | low-med | high | Detected here first; fallback is decision-record Option B (rquickjs) |
| Worker can't fetch the `.wasm` (connect-src) | med | low | Inline base64 variant or add `'self'` to connect-src |
| chai 4 uses APIs QuickJS lacks | low | med | QuickJS is ES2023; test R5 catches it |
| Evaluating 580 KB of vendor JS per job too slow | med | med | Measure; if > 50 ms, lazily load crypto-js only when `require('crypto-js')` is called (phase 04) |
| Handle leaks crash `ctx.dispose()` | med | low | `Scope` + test R1 asserts dispose succeeds |

## Security considerations
- `'wasm-unsafe-eval'` allows WASM compilation only; app JS still cannot `eval`.
- `worker-src 'self'` — no blob/data workers.
- Do not widen `connect-src` beyond `'self'`; never add remote origins.
- Guest isolation tested (R4); no host function returns a host object or exposes IPC.
- The worker itself is app code; it never evaluates guest code with native JS (`eval`/`Function`
  remain blocked by CSP anyway).

## Results (2026-12-02)
- Build: worker chunk 622 KB (incl. chai + crypto-js), `.wasm` 503 KB, main bundle +2 KB.
- Node timing: self-test job 101 ms warm; chai alone 52 ms → phase 04 loads chai and crypto-js lazily.
- QuickJS memory limit stops object allocation but NOT `new Array(n).fill(x)` (160 MB allocated
  under an 8 MB limit in a probe). Backstop: time limit, worker watchdog and `onerror` → worker
  is discarded. Tracked as a risk.
- Chromium CSP emulation not run: the dev machine lacks `libatk` for Playwright's Chromium.
- Native Ubuntu/macOS check pending a CI-built pre-release (plan open question 1).

## Next steps
- Phase 04 builds the `pm` prelude on `runJob`'s `input`/`output` contract.
- If the native check fails: stop, mark plan blocked, revisit decision record Option B.
