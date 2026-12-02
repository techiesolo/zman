# Phase 06 — Collection runner

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: phase-05 (`executeRequest`, trust, Tests UI pieces)
- Docs/research: decision record "Runner (phase 3)"; [research-01](research/research-01-codebase.md) "Tree helpers"

## Overview
- Date: 2026-12-02
- Priority: medium
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Run the saved requests of a collection or folder in order, scripts included,
  and show a pass/fail report.

## Key insights
- `walk(items, visit)` (tree.ts:41) gives document order; `locate()` (:13-26) gives the
  ancestor chain for each request's scripts and auth.
- `executeRequest` from phase 05 already does vars → pre → build → send → post → var ops.
- Runner uses saved requests (`item.request`), not open tab drafts — same as Postman.
- Sidebar opens CollectionDialog from collection/folder menus (Sidebar.tsx:282, :416) → add
  "Run" next to it.

## Requirements
- R1: Sidebar context menu "Run…" on collections and folders opens the Runner dialog with all
  requests in that subtree listed in order, all ticked.
- R2: Options: "Stop on first failure" (off by default), delay between requests (0 ms default,
  0-10000).
- R3: Run: sequential; variable writes from request N visible to request N+1 (current values
  applied after each request, phase 05 R2); `pm.variables` local layer reset per request;
  `pm.info.iteration = 0`.
- R4: Trust is asked once at run start if the collection is untrusted and any script in the run
  is non-empty; "Run without scripts" skips scripts for the whole run.
- R5: A request fails when: transport error, script error, or any failed test. HTTP status alone
  never fails a request (plan open question 3).
- R6: Result table rows: name (with folder path), method, status, time, tests `passed/total`,
  state (pending / running / passed / failed / skipped). Totals at top. Clicking a row shows
  that response (body, headers, tests, console) using the same components as the response panel.
- R7: Cancel stops after cancelling the in-flight request (`backend.cancel`) and marks the rest
  skipped. Closing the dialog cancels.
- R8: Runner results are kept in memory only (not persisted); each request is added to history
  like a normal send.
- R9: README: runner section.

## Architecture
- `src/lib/runner.ts` (NEW, pure-ish): `listRunnable(collection, folderId|null): { requestId, path: string[] }[]`;
  `runSequence(items, exec, opts, onUpdate, isCancelled): Promise<RunSummary>` where `exec` is
  `executeRequest` bound to the store — injectable for tests.
- `src/components/dialogs/RunnerDialog.tsx` (NEW): selection list, options, progress table,
  detail pane (reuse ResponseViewer sub-components: extract `ResponseContent` props so it takes
  a response + tests + logs instead of reading a tab runtime).
- `DialogState` gains `{ type: "runner"; collectionId: string; folderId: string | null }`.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/lib/runner.ts` | list + sequence | NEW |
| `src/components/dialogs/RunnerDialog.tsx` | UI | NEW |
| `src/components/ResponseViewer.tsx` | reuse content view | modify: prop-driven `ResponseContent` |
| `src/components/Sidebar.tsx:282,416` | menu entry | modify |
| `src/store/app.ts:53-66` | DialogState | modify |
| `src/components/dialogs/Dialogs.tsx` | switch | modify |
| `README.md` | docs | modify |
| `tests/runner.test.ts` | runner logic | NEW |

## Implementation steps
1. `listRunnable` + tests (nested folders order, folder subtree, empty).
2. `runSequence` + tests with a fake `exec`: stop-on-failure, cancel mid-run, failure rules
   (R5), delay respected (fake timers).
3. Integration test: real `executeRequest` with fake backend + in-process engine: login →
   `pm.environment.set("token")` → second request header `Bearer {{token}}` receives it.
4. Make `ResponseContent` prop-driven; ResponseViewer still passes tab data.
5. RunnerDialog + DialogState + Sidebar menu.
6. README.

## Todo list
- [x] listRunnable + tests
- [x] runSequence + tests
- [x] chained integration test
- [x] prop-driven ResponseContent
- [x] RunnerDialog + menu
- [x] README

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, `tests/runner.test.ts` passing, 0 failing
- [x] `npm run build` exits 0
- [ ] Browser preview: run a 4-request folder (login → create → read → delete) against a local
      echo server; all 4 pass; second request's sent headers show the token from the first
- [ ] Cancel during request 2 → request 2 cancelled, 3-4 skipped, dialog stays usable
- [ ] Ubuntu build (alpha tag): same flow works (manual, recorded)

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Making ResponseContent prop-driven regresses the main panel | med | med | refactor step alone, manual check of body/headers/cookies |
| Long runs flood history (500 cap) | med | low | accepted; history cap already handles it |
| Runner and a tab send the same request concurrently | low | low | independent sendIds; no shared runtime |

## Security considerations
- Same trust gate as single sends (R4); a run cannot bypass it.
- No new data persisted; history entries as today.

## Results (2026-12-02)
- Trust for a run is asked inside the runner dialog ("Trust and run" / "Run without scripts"):
  the app shows one dialog at a time, so the shared trust dialog would have closed the runner.
- Orchestration in `src/store/runner.ts` (`startRun`, `untrustedScriptSources`); pure sequencing
  in `src/lib/runner.ts`. History entry creation shared with `send` (`historyEntryFor`).
- `ResponseContent` was already prop-driven after phase 05; it is now exported and reused.
- Added a "cancelled" row state for the request in flight when the run is stopped.
- Browser-preview and Ubuntu-build checks not run (no browser on the dev machine; no CI build yet).

## Next steps
- Release: tag `v1.2.0` after phases 01-05, `v1.3.0` after 06 (or together, user's call).
- Later candidates (not planned): iterations/data files, `setNextRequest`.
