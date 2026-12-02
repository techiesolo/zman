# Phase 04 — `pm.*` API in the sandbox

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: phase-01 (engine `runJob`), phase-03 (`Scripts` type)
- Docs/research: decision record "Supported `pm.*` subset"; [research-02](research/research-02-quickjs-libs.md)

## Overview
- Date: 2026-12-02
- Priority: high
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: A guest-side prelude implements the `pm` object, legacy globals and
  `require`, on top of `runJob`'s JSON input/output. Pure and node-tested; not wired to the UI.

## Key insights
- `runJob` passes `input` as JSON and receives `output` via `__zmanEmit` (phase 01) → all
  `pm` state lives in the guest during a job; the host only diffs the result. No per-call
  host round trips, no handle bookkeeping.
- Response types: `HttpResponseData` types.ts:133-142 (`headers: [string,string][]`, body
  text or base64). Request: `RequestDef` + resolved URL.
- Postman runs scripts collection → folders (outer → inner) → request, each sharing variable
  state; `pm.variables.set` is a per-execution layer (decision record).
- Only fixture script today: `pm.response.json()` + `pm.environment.set` (shop-api :15-25).

## Requirements
- R1: Contract (src/script/types.ts, NEW):
  ```ts
  type VarScopeName = "globals" | "collection" | "environment";
  interface ScriptVarScope { name: VarScopeName; available: boolean; values: Record<string,string> } // effective (current ?? shared), enabled rows
  interface ScriptRequest { method: string; url: string; headers: [string,string][]; body: { mode: BodyMode; raw?: string } }
  interface ScriptResponse { code: number; status: string; headers: [string,string][]; responseTime: number; responseSize: number; text: string | null } // null = binary/too large
  interface ScriptInput { event: "prerequest" | "test"; info: { requestName: string; requestId: string; iteration: number };
    scopes: ScriptVarScope[]; local: Record<string,string>; request: ScriptRequest; response?: ScriptResponse }
  type VarOp = { scope: VarScopeName; op: "set"; key: string; value: string } | { scope: VarScopeName; op: "unset"; key: string } | { scope: VarScopeName; op: "clear" }
  interface TestResult { name: string; passed: boolean; error?: string; script: string; skipped?: boolean }
  interface ScriptOutput { varOps: VarOp[]; local: Record<string,string>; request?: ScriptRequest; tests: TestResult[] }
  interface ScriptRunResult extends ScriptOutput { logs: LogLine[]; errors: ScriptError[] }
  function runScriptChain(module, scripts: ScriptSource[], input: ScriptInput, limits): ScriptRunResult
  ```
- R2: `pm.test(name, fn)` records pass/fail (error message from the thrown error);
  `pm.test.skip(name)` records skipped. Async test functions: unsupported → recorded as
  failed "async tests are not supported in zman".
- R3: `pm.expect` = chai 4 `expect`; `chai` global not exposed.
- R4: `pm.response`: `code`, `status`, `headers.get(name)` (case-insensitive) /
  `headers.has` / `headers.toObject()`, `responseTime`, `responseSize`, `text()`, `json()`
  (throws `"Response is not valid JSON"` on parse error), and assertions
  `pm.response.to.have.status(code|text)`, `.to.have.header(name[, value])`,
  `.to.have.body(string)`, `.to.have.jsonBody([path[, value]])`,
  `.to.be.ok|success|error|clientError|serverError|json`. Missing in `prerequest`
  → accessing `pm.response` throws "pm.response is only available in post-response scripts".
- R5: `pm.request`: `method`, `url.toString()`, `headers.get/has/add({key,value})/upsert/remove`,
  `body.raw` (read/write when mode is raw). Writes allowed only in `prerequest`; changes
  returned in `output.request`.
- R6: Variables: `pm.globals|collectionVariables|environment` `.get/.set/.unset/.has/.clear/.toObject()`;
  `pm.variables.get` resolves local → environment → collection → globals; `.set` writes `local`;
  `.has/.toObject`. Setting a scope with `available:false` (no active env / scratch tab)
  throws "No active environment" / "Request is not in a collection". Values set are
  stringified (`String(v)`); objects → `JSON.stringify`.
  `pm.variables.replaceIn(text)` resolves `{{name}}` with the same lookup.
- R7: `pm.info`: `eventName`, `requestName`, `requestId`, `iteration`.
- R8: `require("crypto-js")` → CryptoJS (loaded lazily on first require); any other module →
  throws `"require('<name>') is not supported in zman"`. `atob`, `btoa` available.
- R9: Legacy: `tests["name"] = bool` → test results (after each script); `responseBody`,
  `responseCode {code,name}`, `responseHeaders`, `responseTime`, `request {url, method, headers}`,
  `globals`/`environment` snapshot objects, `postman.setEnvironmentVariable/getEnvironmentVariable/
  clearEnvironmentVariable/setGlobalVariable/getGlobalVariable/clearGlobalVariable`.
- R10: Unsupported members throw `"<api> is not supported in zman"`: `pm.sendRequest`,
  `pm.execution.setNextRequest`, `postman.setNextRequest`, `pm.visualizer`, `pm.cookies`,
  `pm.vault`, `pm.iterationData` (returns empty-get object instead: `.get()` → undefined —
  Postman scripts read it defensively), `_`, `moment` (via require).
- R11: Variable writes from script N are visible to script N+1 in the same chain; `varOps`
  is the ordered list of all writes (host applies them in order).
- R12: `scanUnsupported(code): string[]` (pure, host side) lists names from R10 found by
  regex — used by the Import dialog in phase 05.

## Architecture
- `src/script/prelude.js` (NEW, plain ES2020 run inside QuickJS, imported `?raw`): builds `pm`,
  legacy globals, `require`, test collector; reads `JSON.parse(__zmanInput)`; per-script hooks
  `__zmanBegin(name)` / `__zmanEnd()` (legacy `tests` flush); final `__zmanEmit(JSON.stringify(output))`.
- `src/script/run.ts` (NEW): `runScriptChain` = `runJob` with prelude + scripts + epilogue;
  maps `EngineOutcome.output` → `ScriptOutput`. Host side never trusts guest output shape:
  validates with a small type guard; invalid → error "script engine returned malformed output".
- `src/script/scan.ts` (NEW): `scanUnsupported`.
- Lazy crypto-js: vendor source passed in, evaluated only on first `require("crypto-js")` via a
  host function that evals it into the same context (keeps phase-01 cost low).

## Related code files
| File | Role | Change |
|---|---|---|
| `src/script/types.ts` | contracts | NEW |
| `src/script/prelude.js` | guest `pm` implementation | NEW |
| `src/script/run.ts` | chain runner | NEW |
| `src/script/scan.ts` | unsupported scan | NEW |
| `src/script/engine.ts` | engine | minor: host hooks for begin/end, lazy eval |
| `src/script/worker.ts`, `client.ts` | worker protocol | job type → `runScriptChain` |
| `tests/pm.test.ts` | pm API tests | NEW |
| `tests/fixtures/scripts.postman_collection.json` | real-world scripts | reuse from phase 03 |

## Implementation steps
1. `types.ts` contracts.
2. Prelude skeleton: input parse, test collector, `pm.test`, `pm.expect`, `console` (from
   phase 01), emit. Tests: pass, fail message, skip, async rejected.
3. Variables (R6, R11) + `replaceIn` — tests for each scope, availability errors, chain visibility,
   op ordering, stringification.
4. `pm.response` + assertions (R4) — tests with JSON, non-JSON, binary (`text:null`), headers
   case-insensitivity.
5. `pm.request` (R5) — pre vs post write rules.
6. `pm.info`, `require`, `atob/btoa`, lazy crypto-js (R7, R8) — HMAC equals node crypto.
7. Legacy API (R9) and unsupported stubs (R10); `scanUnsupported` (R12).
8. Run every script in `tests/fixtures/*.postman_collection.json` through `runScriptChain`
   with a synthetic response → no "not supported" errors except listed ones.

## Todo list
- [x] contracts
- [x] prelude: tests/expect/console/emit
- [x] variables + replaceIn
- [x] pm.response + assertions
- [x] pm.request
- [x] info / require / atob / lazy crypto-js
- [x] legacy + unsupported + scan
- [x] fixture scripts sweep

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, `tests/pm.test.ts` passing, 0 failing
- [x] shop-api Login script with `{"token":"abc"}` response → `varOps` = `[{scope:"environment",op:"set",key:"token",value:"abc"}]`
- [x] A chain of 3 scripts (collection/folder/request) where each reads the previous one's
      `pm.environment.set` passes
- [x] Warm `runScriptChain` for one 10-line test script < 50 ms in node (measured, printed by test)

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Postman semantics differ subtly (header case, `status` text) | med | med | fixture sweep; document differences in README |
| Guest returns crafted output to confuse host | med | low | host validates shape; values are strings; host applies ops via store API only |
| Prelude grows large and slow | low | low | prelude evaluated once per job; measured |
| Scripts rely on `setTimeout`/promises | low | low | clear error; not planned |

## Security considerations
- Guest output is untrusted data: validate types, cap sizes (each value ≤ 1 MB, ≤ 1000 ops,
  ≤ 1000 tests, ≤ 1000 log lines × 10 KB) — enforce in `run.ts`.
- `pm.request` edits cannot add file paths: body edits only for `raw`; form-data/binary file
  paths are not exposed or writable (a script must not make zman upload arbitrary local files).
- `require` resolves only the bundled crypto-js source.

## Results (2026-12-02)
- Warm run of a short test script: 5.8 ms in node (chai and crypto-js load only when used).
- Added `String.prototype.has` (Postman legacy sandbox provides it; `responseBody.has("x")`).
- `pm.iterationData` returns an empty reader instead of throwing (Postman scripts read it
  defensively); `require('chai')` is allowed besides crypto-js.
- Request edits are validated on the host; binary/form-data paths are never applied (phase 05
  only applies method, url, headers and raw body).

## Next steps
- Phase 05 builds `ScriptInput` from app state, runs pre/post chains in `send`, applies
  `varOps` via `setLocalValue`, and shows tests/logs.
