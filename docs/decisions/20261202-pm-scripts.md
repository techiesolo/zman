# Pre-request and test scripts (`pm.*`) in a QuickJS sandbox

- Date: 2026-12-02
- Status: decided
- Supersedes: capture rules (1.2) and the runner design (1.4) in
  `20261117-next-features-roadmap.md`. Local values / git sync and OAuth 2.0 client credentials
  from that roadmap still stand.

## Problem

- Test requests the way Postman does, with scripts:
  - assert on responses (`pm.test`, `pm.expect`) and see pass/fail;
  - chain requests: take a token or id from a response and use it in the next request;
  - pre-request logic: signatures, timestamps, hashes, header/body changes;
  - run a folder or collection in order and get a test report.
- Most scripts in imported Postman collections should run unchanged. Today they are kept in
  `postman.event` and only written back on export.
- Scripts come from untrusted sources too: collections from a team or the internet.
- Scripts do not need network, file or module access (`pm.sendRequest` not required).
- Constraints:
  - Webview CSP is `script-src 'self'`: no `eval`, no `new Function`, no WASM.
  - `connect-src` allows `ipc:`. Any JS running natively in the webview (worker or iframe
    included) can call Tauri commands: file reads/writes and arbitrary HTTP.
  - Rust cannot be compiled on the development machine; only CI compiles it.
  - Data is planned to be synced with git; tokens must not land in committed files.

## Options considered

### Option A — QuickJS (WASM, quickjs-emscripten) in a Web Worker (chosen)
- Each script runs in a fresh QuickJS context that only sees what zman injects: `pm`,
  `console`, chai, crypto-js. No `fetch`, IPC, DOM or timers.
- Worker keeps the UI responsive; interrupt handler enforces a time limit, memory limit set on
  the runtime, worker terminated as a last resort.
- Pros: real isolation from IPC; all logic stays in TypeScript, matching the existing rule that
  the UI resolves variables and builds requests; testable in Vitest (QuickJS runs under Node).
- Cons: CSP gains `'wasm-unsafe-eval'` (WASM compilation only; app JS still cannot eval);
  bundle grows by about 1 MB; slower than a JIT, irrelevant for test-sized scripts.
- Risk: WASM under that CSP is unverified on WebKitGTK and WKWebView; chai/crypto-js must load
  inside QuickJS.

### Option B — rquickjs on the Rust side
- A `run_script` command runs the script and returns variable changes, request edits and test
  results.
- Pros: CSP unchanged; sandbox outside the webview.
- Cons: the `pm.*` shim is still JS but only testable through cargo, which cannot run locally;
  response crosses IPC again; logic split across two languages; harder to debug.
- Risk: every iteration of the shim waits on CI.

### Option C — Native JS in a worker or sandboxed iframe — rejected
- Fastest and fully Postman-compatible, but needs `'unsafe-eval'` and the script can reach
  `ipc:`. Unacceptable with untrusted collections.

## Decision

- **Option A**, delivered in three phases, each usable on its own:
  1. Engine + post-response (test) scripts + variable reads/writes + Test Results tab.
     Covers assertions and request chaining.
  2. Pre-request scripts: `pm.request` edits, crypto-js for signing.
  3. Collection runner: sequential run of a folder/collection with a pass/fail report.
- **Trust per collection**: the first time a collection with scripts would run them, ask; store
  a trusted flag. Existing and newly imported collections start untrusted. Untrusted scripts
  are skipped with a visible notice, the request still sends.
- **Script writes go to current (local) values**, never to shared values, so they never reach a
  synced file. Local values (roadmap 1.1) are therefore a prerequisite.
- Why A won: only option that isolates untrusted code from IPC while keeping the code in
  TypeScript, which is the only language that can be tested locally.

## Implementation considerations

- **Order**: roadmap 1.1 (local values) → phase 0 spike → phase 1 → phase 2 → phase 3.
  OAuth client credentials can slot in anywhere after 1.1.
- **Phase 0 spike (about 0.5–1 day)**: add `'wasm-unsafe-eval'`, load quickjs-emscripten in a
  worker, eval a chai assertion and a crypto-js HMAC. Verify in CI-built Ubuntu and macOS
  builds, not only `npm run dev` (Tauri's CSP is not applied there).
- **Schema (one-way door)**:
  - Add `scripts?: { pre?: string; post?: string }` to `Collection`, `FolderItem`, `RequestItem`.
  - Add `trusted?: boolean` to `Collection`.
  - Migrate on load: lift `prerequest`/`test` events out of `postman.event`; keep other events
    in passthrough.
  - Export writes `scripts` back as Postman `event` (`prerequest`, `test`).
  - Add a file-format version to collection files at the same time (roadmap already noted they
    have none).
- **Execution order** (as Postman): pre-request collection → folders → request; send;
  post-response collection → folders → request. A script error fails that script, is shown,
  and does not stop the remaining scripts or the send.
- **Supported `pm.*` subset**:
  - `pm.test`, `pm.expect` (chai), `pm.response` (`code`, `status`, `headers`, `responseTime`,
    `responseSize`, `text()`, `json()`, `to.have.status/header/body/jsonBody`).
  - `pm.request` (`url`, `method`, `headers.add/upsert/remove`, `body`) — phase 2.
  - `pm.environment`, `pm.collectionVariables`, `pm.globals`: `get/set/unset/has`.
    `pm.variables.get` resolves across scopes; `pm.variables.set` lives for the current run only.
  - `pm.info` (`requestName`, `requestId`, `eventName`, `iteration`), `console.*`.
  - `require('crypto-js')`, `atob`, `btoa`.
  - Legacy API: `tests["name"] = bool`, `responseBody`, `responseCode`, `responseHeaders`,
    `postman.setEnvironmentVariable/getEnvironmentVariable/setGlobalVariable`.
  - Anything else throws `"<api> is not supported in zman"`; never silently ignored.
- **Not planned (YAGNI)**: `pm.sendRequest`, `pm.execution.setNextRequest` / `postman.setNextRequest`,
  iterations and data files, lodash, moment, `pm.visualizer`, `pm.cookies`, `pm.vault`.
- **Data passed to the worker**: serialized request, response (body as text, capped size),
  variable snapshot. Returned: variable diffs, request diff, test results, console lines.
  The store applies diffs; the worker never touches app state.
- **Limits**: about 5 s CPU and 64 MB per script, configurable later if needed.
- **UI**: Scripts tab (Pre-request / Post-response) on request, folder and collection, reusing
  the CodeMirror JS editor; Test Results tab and console output in the response panel; trust
  prompt; Import dialog keeps telling which collections contain scripts.
- **Runner (phase 3)**: tick requests in a folder/collection, run in order through the same
  send pipeline, stop-on-failure toggle, cancel, table of status/time/tests, click a row to see
  the response.

## Risks & mitigations

- **WASM blocked or broken on one WebKit**: found in phase 0 before any other work. Fallback is
  Option B (rquickjs), accepting CI-only iteration.
- **Malicious script exfiltrates secrets** by writing them into a URL a later request sends.
  Sandbox cannot stop this. Mitigation: per-collection trust prompt, untrusted by default.
- **Infinite loop / memory bomb**: interrupt handler and memory limit; terminate the worker if
  it stops answering.
- **Imported scripts use unsupported APIs**: clear "not supported" error per script; the Import
  dialog lists unsupported API names it finds by a simple scan.
- **Schema migration loses scripts**: round-trip tests on the existing Postman fixtures
  (import → save → reload → export, compare `event`).
- **chai/crypto-js too heavy in QuickJS**: measure in phase 0; if context setup is slow, build a
  pre-initialized context per run instead of per script.
- **Subset keeps growing**: additions only when a real collection needs them.

## Success metrics

- The Postman fixtures in `tests/fixtures` and the user's real collections run their test
  scripts with no edits, except those using APIs listed as not planned.
- A log in → create → read → delete flow runs in the runner with one click, no copied values.
- A script with `while(true){}` or a 1 GB allocation is stopped and reported; the UI stays
  responsive.
- A script cannot reach the network or files (tests: `fetch`, `XMLHttpRequest`, `import()`,
  `__TAURI_INTERNALS__` are all undefined inside the context).
- After a week of use, no token written by a script appears in `git log -p` of the data repo.

## Open questions

- Whether trust is per collection only, or also asked again when a script changes after import.
- Whether to show a diff of what a script changed on the request (phase 2) in the response panel.
- What counts as a failure in the runner: transport error, failed test, or status ≥ 400.
- Response body size cap passed to scripts, and how binary bodies appear (`text()` vs error).
- Whether the time and memory limits should be user settings.
