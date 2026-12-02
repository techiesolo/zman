# Phase 05 — Send integration, UI, trust

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: phase-01, 02, 03, 04
- Docs/research: [research-01](research/research-01-codebase.md) "Send pipeline", "UI"

## Overview
- Date: 2026-12-02
- Priority: high
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: `send` runs pre-request scripts before building the request and post-response
  scripts after the response; variable writes go to current values; results show in the
  response panel. Scripts are edited on requests, folders and collections; untrusted
  collections prompt before running.

## Key insights
- Pre hook: between app.ts:567 and :576; `sendId`/`sending` must be set first (move :585-586
  up) so Cancel and `current()` (:602) cover a running script.
- Post hook: after `if (!current()) return;` (:606); re-check `current()` after awaiting scripts.
- `TabRuntime` (:43-51) holds per-tab results; `IDLE` (:51) needs the new fields.
- `ResponseViewer` only renders sections with a response (:167-236); pre-request errors and
  logs must show in the outer error state (:140-162).
- `confirm` dialog is destructive-only and has no cancel callback (SaveDialogs.tsx:122-147) →
  new `trustScripts` dialog type.
- RequestEditor sections :22, :117-122; CollectionDialog sections :17, :41-45 (also handles
  folders); CodeEditor supports `"javascript"` (:14).

## Requirements
- R1: Order: pre chain = collection → folders (outer→inner) → request, run once as one
  `runScriptChain`; then vars rebuilt (scopeVars + `local` layer from the script) → request
  built from the script-modified request → sent → post chain likewise. Empty scripts skipped;
  no scripts at all → no worker call (zero overhead).
- R2: Variable ops applied in order after each chain via `setLocalValue`; `set` on a name
  with no enabled row in that scope appends a shared row `{key, value:"", enabled:true}` and
  sets its current value. `unset` clears the current value only. `clear` clears all current
  values of that scope.
- R3: Pre-chain request edits apply to the request being sent only, never to the draft or saved
  request. Applied fields: method, url, headers, raw body.
- R4: A pre-script error does not stop the send (Postman behaviour); it is shown in Console and
  as a warning banner. A timeout/engine failure is shown the same way.
- R5: `TabRuntime` gains `tests: TestResult[]`, `logs: LogLine[]`, `scriptErrors: ScriptError[]`,
  `scriptsSkipped?: "untrusted"`; reset at each send.
- R6: Response panel: "Tests" section with badge `passed/total` (red when any failed): list
  of results with script name; "Console" section with level-colored lines and script errors.
  Both also visible when the send failed or never happened (pre-script errors).
- R7: Scripts editor: RequestEditor "Scripts" section with "Pre-request" / "Post-response"
  toggle and a JavaScript CodeEditor; badge when non-empty. CollectionDialog "Scripts" section
  for collections and folders, same editor.
- R8: Trust: before running scripts of a collection whose `trusted !== true` and whose chain is
  non-empty, open `trustScripts` dialog: "This collection contains scripts. Run them?" listing
  which nodes have scripts; buttons "Trust and run" (sets `trusted: true`, continues) and
  "Send without scripts" (continues with scripts skipped, `scriptsSkipped: "untrusted"` shown
  as notice). Dialog result is awaited by `send`. Scratch tabs (no collection): request
  scripts always run (typed by the user).
- R9: CollectionDialog General: "Trusted to run scripts" switch (revoke/grant).
- R10: Import dialog: per imported collection with scripts, show names found by
  `scanUnsupported` ("uses pm.sendRequest — not supported").
- R11: History entry gains optional `tests?: { passed: number; failed: number }`.
- R12: README: remove scripts from "Not supported", add a "Scripts" section (supported API,
  not supported list, trust, where variable writes go).

## Architecture
```
send(tabId)
 ├ ctx, env, scopeVars           (app.ts:564-567, phase 02)
 ├ sendId/sending set            (moved up)
 ├ chain = collectScripts(ctx, draft)       src/script/chain.ts NEW
 ├ if chain non-empty && untrusted → await askTrust(collectionId)
 ├ pre = await runScripts(prereqInput)      (worker client)
 │   applyVarOps(pre.varOps); local = pre.local; request' = applyRequestEdits(draft, pre.request)
 ├ built = buildRequest({ request', vars: scopeVars + local, ... })
 ├ response = await backend.send(...)
 ├ post = await runScripts(testInput)  → applyVarOps
 └ setRuntime({ response, tests, logs, scriptErrors })
```
- `src/script/chain.ts` (NEW, pure): `collectScripts(collection|undefined, ancestors, request): { pre: ScriptSource[]; post: ScriptSource[] }`;
  `toScriptRequest(spec or RequestDef)`; `toScriptResponse(HttpResponseData, capBytes)`;
  `applyRequestEdits(RequestDef, ScriptRequest): RequestDef`.
- `src/store/app.ts`: `applyVarOps(collectionId, envId, ops)` action; `askTrust(collectionId): Promise<boolean|"skip">`
  implemented by opening the dialog with a resolver stored outside Zustand state (module-level map
  keyed by dialog id; resolve on button or on close = skip).
- A shared `executeRequest(...)` helper factored out of `send` now, so phase 06 reuses it:
  input `{collection, ancestors, request, requestName, requestId, signal-ish sendId}`, output
  `{response|error, tests, logs, scriptErrors, built}`. `send` = executeRequest + tab runtime +
  history.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/store/app.ts:43-66,559-619` | runtime, dialogs, send | modify; factor `executeRequest` |
| `src/script/chain.ts` | chain/request/response mapping | NEW |
| `src/components/ResponseViewer.tsx:24,140-236` | Tests/Console | modify |
| `src/components/RequestEditor.tsx:22,117-122,245-307` | Scripts section | modify |
| `src/components/ScriptEditor.tsx` | pre/post toggle + CodeEditor | NEW |
| `src/components/dialogs/CollectionDialog.tsx:17,41-45` | Scripts section, trusted switch | modify |
| `src/components/dialogs/TrustDialog.tsx` | trust prompt | NEW |
| `src/components/dialogs/Dialogs.tsx:13-37` | dialog switch | modify |
| `src/components/dialogs/ImportDialog.tsx:191-200` | unsupported API notice | modify |
| `src/model/types.ts:151-165` | HistoryEntry.tests | modify |
| `README.md` | docs | modify |
| `tests/chain.test.ts` | pure mapping tests | NEW |
| `tests/send-scripts.test.ts` | store `send` with scripts | NEW |

## Implementation steps
1. `chain.ts` + tests (order, empty skipping, request edits incl. header case, response cap,
   binary → `text:null`).
2. Factor `executeRequest` out of `send` with no behaviour change; existing tests green.
3. Add script steps to `executeRequest`; `applyVarOps`; runtime fields; history `tests`.
4. `tests/send-scripts.test.ts`: store test (pattern tabs.test.ts:9-12) with a fake backend
   `send` returning a JSON response and the real engine run in-process (inject a `runScripts`
   implementation that calls `runScriptChain` directly instead of the worker — the worker
   wrapper is a thin transport covered in phase 01). Cases: token chaining into current value;
   pre-script changes header; pre-script error still sends; untrusted + skip; cancel during
   script → no response applied.
5. Trust dialog + `askTrust`; CollectionDialog trusted switch.
6. ScriptEditor in RequestEditor and CollectionDialog.
7. ResponseViewer Tests/Console sections, outer-state rendering.
8. Import dialog unsupported notice; README.

## Todo list
- [x] chain.ts + tests
- [x] executeRequest refactor (no behaviour change)
- [x] scripts in executeRequest, applyVarOps, runtime fields, history tests
- [x] send-scripts store tests
- [x] trust dialog + switch
- [x] ScriptEditor (request, folder, collection)
- [x] Tests/Console UI
- [x] Import notice + README

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing (incl. existing tabs/core tests after refactor)
- [x] `npm run build` exits 0
- [ ] Browser preview (httpbin-like local echo or mock): request with post script
      `pm.test("ok", () => pm.response.to.have.status(200)); pm.environment.set("x", pm.response.json().a)`
      → Tests badge 1/1, env table Current value of `x` filled, shared value empty
- [ ] Import shop-api fixture → send Login → trust dialog appears; "Send without scripts" →
      notice, no var write; "Trust and run" → no prompt next time
- [ ] `while(true){}` post script → Console shows timeout error within ~5 s, UI stays responsive
- [ ] Ubuntu build (alpha tag): same flow works (manual, recorded)

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `send` refactor regresses existing behaviour | med | high | refactor step alone first with existing tests green |
| Awaiting a dialog inside `send` leaves `sending` stuck | med | med | closing the dialog resolves "skip"; tab close cancels |
| Script latency makes every send slower | low | med | no worker call when chain empty; worker kept warm |
| Script writes many rows into env files (unknown names) | low | low | rows created with empty shared value only |

## Security considerations
- Trust prompt before any untrusted collection's script runs; folder/request scripts inside a
  collection follow the collection's trust.
- Pre-script request edits cannot touch file paths (form-data/binary) — phase 04 contract.
- Variable writes go to `local.json` only (shared value stays empty for created rows), so
  secrets set by scripts never reach collection/environment files or exports.
- Exfiltration risk remains for trusted collections (decision record); README says so.

## Results (2026-12-02)
- `executeRequest` is exported from `src/store/app.ts`; `send` keeps the tab/runtime/history part.
- Engine is injectable through `src/script/executor.ts` (`setScriptEngine`), which the store
  tests use to run the real engine in-process; the worker transport is covered in phase 01.
- `cancel` now also ends a send whose scripts are still running (runtime marked cancelled; late
  results are dropped).
- Fixed on the way: pasting a cURL command into the URL field no longer wipes the request's scripts.
- Browser-preview and Ubuntu-build checks not run (no browser on the dev machine; no CI build yet).
- Main bundle +41 KB (the `pm` prelude is sent to the worker with each job).

## Next steps
- Phase 06 runner reuses `executeRequest`.
