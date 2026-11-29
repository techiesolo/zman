# Phase 03 — Auto-save on tab close

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: none
- Docs/research: n/a

## Overview
- Date: 2026-11-29
- Priority: medium
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Closing a tab no longer asks. Unsaved changes are written to the tab's saved
  request and the tab closes. A tab with no saved request is closed and its changes are dropped.

## Key insights
- Every single-tab close goes through `requestCloseTab` (`src/store/app.ts:495-501`): X button and
  middle click (`TabBar.tsx:74-90`), context menu Close (`TabBar.tsx:51`), Ctrl/Cmd+W
  (`App.tsx:46-48`). When the tab is dirty it opens the `closeTab` dialog.
- "Close others" / "Close all" use `closeMany` (`TabBar.tsx:8-18`), which skips dirty tabs and
  toasts how many were kept.
- `saveTab` (`store/app.ts:516-530`) writes the draft to the source request and returns `true`;
  for a tab without `source` it opens the Save As dialog and returns `false` — it must not be
  called for such tabs on close.
- `isTabDirty` (`store/app.ts:666-669`): with a source, draft ≠ saved request; without one, `touched`.
- A tab whose request was deleted is already turned into a source-less tab (`store/app.ts:162`),
  so "source set but request missing" does not need its own branch; `tabContext` returning null
  falls back to `touched`.
- After this change nothing opens `{ type: "closeTab" }`, and `saveAs.closeAfter` is only ever
  `false` (`RequestEditor.tsx:124`, `store/app.ts:521`; the `true` caller is
  `SaveDialogs.tsx:118`, inside the dialog being removed). Both are dead and get deleted.
- Tests run in node (`vite.config.ts:19`) and `src/backend/index.ts:38` reads `window` at import.
  A store test must define `globalThis.window = {}` before a dynamic `import("../src/store/app")`;
  the mock backend has no other top-level browser access (`src/backend/mock.ts:10-13`).

## Requirements
- R1: `requestCloseTab(id)` on a dirty tab with a `source` saves the draft to that request, then
  closes the tab. No dialog opens.
- R2: `requestCloseTab(id)` on a tab without a `source` closes it, dirty or not. No dialog opens.
- R3: `requestCloseTab(id)` on a clean tab closes it and does not modify its collection (the
  collection object keeps its identity, so no file is rewritten).
- R4: "Close others" and "Close all" close every targeted tab under R1–R3; nothing is kept back
  and the "kept open" toast is gone.
- R5: Closing a tab that is sending still cancels the request (unchanged, `store/app.ts:485-486`).
- R6: `CloseTabDialog`, the `closeTab` dialog type and the `closeAfter` field no longer exist.

## Architecture
```
requestCloseTab(id):
  tab = find(id); if none → return
  if (tab.source && isTabDirty(state, tab)) state.saveTab(id)
  state.closeTab(id)
```
- `closeMany(ids)` in `TabBar.tsx` becomes a loop over `requestCloseTab`, reading fresh state
  for each id.
- Doc comment on `requestCloseTab` (`store/app.ts:132`) changes to: closes the tab, first saving
  unsaved changes to its request; a tab that belongs to no collection is closed as it is.
- `DialogState`: remove `{ type: "closeTab"; tabId }`; `saveAs` becomes `{ type: "saveAs"; tabId }`.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/store/app.ts:495-501` | `requestCloseTab` | modify: save then close |
| `src/store/app.ts:55-56,132,521` | dialog types, doc comment, `saveTab` | modify: drop `closeTab` type and `closeAfter` |
| `src/components/TabBar.tsx:7-18` | `closeMany` | modify: close everything, no toast |
| `src/components/dialogs/SaveDialogs.tsx:9,31,107-153` | `SaveAsDialog`, `CloseTabDialog` | modify: drop `closeAfter`; delete `CloseTabDialog` |
| `src/components/dialogs/Dialogs.tsx:5,19-21` | dialog switch | modify: drop the `closeTab` case and `closeAfter` prop |
| `src/components/RequestEditor.tsx:124` | Save As menu entry | modify: drop `closeAfter` |
| `tests/tabs.test.ts` | — | NEW |

## Implementation steps
1. `tests/tabs.test.ts`: set `globalThis.window = {}`, dynamically import the store, seed it with
   `useApp.setState` (one collection holding one request; do not call `init`). Cases:
   - dirty tab with source → after `requestCloseTab`: tab gone, saved request deep-equals the
     draft, `dialog` is null;
   - clean tab with source → tab gone, `collections[0]` is the same object as before;
   - touched tab without source → tab gone, `dialog` is null, collections unchanged;
   - closing the active tab activates its neighbour (existing behaviour, guards the refactor);
   - unknown id → state unchanged.
2. `src/store/app.ts:495`: rewrite `requestCloseTab` as in Architecture; update its doc comment.
3. `src/components/TabBar.tsx:7-18`: `closeMany` calls `useApp.getState().requestCloseTab(id)`
   for each id; remove the counter, the toast and the now-unused `isTabDirty` use in that function
   (the import is still needed by `TabButton`).
4. `src/components/dialogs/SaveDialogs.tsx`: delete `CloseTabDialog`; remove the `closeAfter` prop
   and the `if (closeAfter) app.closeTab(tabId)` line from `SaveAsDialog`; drop imports left unused.
5. `src/components/dialogs/Dialogs.tsx`: remove the `closeTab` case, the `CloseTabDialog` import
   and the `closeAfter` prop.
6. `src/store/app.ts:55-56,521` and `src/components/RequestEditor.tsx:124`: remove the `closeTab`
   dialog type and every `closeAfter`.

## Todo list
- [x] Store tests for close behaviour
- [x] `requestCloseTab` saves then closes
- [x] `closeMany` closes everything
- [x] Remove `CloseTabDialog`, `closeTab` dialog type, `closeAfter`

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing, and the 5 cases in `tests/tabs.test.ts` are listed as passed
- [x] `grep -rn "CloseTabDialog\|closeAfter\|\"closeTab\"" src` prints nothing
- [x] `npm run dev`: open a saved request, change a header, click X → the tab closes with no
      dialog; reopening the request shows the changed header
- [x] Same result with middle click, Ctrl/Cmd+W and context menu → Close
- [x] With one edited saved tab and one edited "Untitled Request" open, context menu → Close all
      closes both; no toast; the saved request has its edit
- [x] Save (Ctrl/Cmd+S) on an "Untitled Request" still opens the Save As dialog and leaves the
      tab open after saving

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| An accidental edit is saved over the request on close, with no prompt and no undo | medium | medium | Chosen behaviour; collections are plain files the user keeps in git (decision record 2026-11-17); open question 2 offers a toast |
| Work in an "Untitled Request" is lost on close without warning | medium | medium | Chosen behaviour, stated in the plan; history still holds any request that was sent |
| Store cannot be imported in the node test environment | low | low | `window` stub before a dynamic import; if it still fails, move the decision into a pure `closeAction(tab, dirty): "save-close" \| "close"` in `src/lib` and test that |
| A leftover reference to the removed dialog type | low | low | `tsc` fails on the union; grep criterion above |

## Security considerations
- No new input, permission or network surface. The change removes a confirmation before an
  overwrite of the user's own local file; the written data is the same data Save writes today,
  through the same `updateItem` path.

## Next steps
- None in this plan. `zk:cook` updates the phase table in [plan.md](plan.md) when all three are done.
