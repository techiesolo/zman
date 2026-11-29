# Phase 02 — Resizable key/value columns

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: none (shares `tests/ui.test.ts` with phase 01; create the file if it is missing)
- Docs/research: n/a

## Overview
- Date: 2026-11-29
- Priority: medium
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Drag the border between the Key and Value columns of a key/value table to change
  how the width is shared. One shared, persisted ratio for every table.

## Key insights
- Every key/value grid is the single component `KVTable` (`src/components/ui/KVTable.tsx`), used
  for Params and path variables (`RequestEditor.tsx:240,255`), Headers (`RequestEditor.tsx:285`),
  Body form-data and urlencoded (`BodyEditor.tsx:90,102`), and the variables and collection
  dialogs (`VariablesDialog.tsx:65`, `CollectionDialog.tsx:84`). One change covers all of them.
- Column widths are one template string used by the header row and every data row
  (`KVTable.tsx:56`): `30px minmax(0,1fr) minmax(0,1.4fr) 30px` — key gets 1/2.4 ≈ 0.417.
  `fixedKeys` tables have no 30 px side columns.
- `Split.tsx:22-43` is the repo's drag pattern: `setPointerCapture` on the handle, listeners on
  the handle, clamp, call back with the new size. Its hit area is a 7 px strip with
  `group-hover:bg-accent/40` (`Split.tsx:58-64`). Reuse the look and the mechanics.
- Sizes of draggable panes live in `layout` (`store/app.ts:95,191`), are changed with `setLayout`
  (`store/app.ts:237`), read back field by field with a type check (`persist.ts:189-193`) and
  persisted on change (`persist.ts:327`).
- `ui/bits.tsx:3` already reads `useApp` from a `ui/` component, so `KVTable` may too; that avoids
  threading a prop through seven call sites.

## Requirements
- R1: `layout.kvKey` is the key column's share of the key+value width; default `1 / 2.4`; always
  within 0.15–0.85.
- R2: A vertical handle sits on the key/value border over the full height of the table (header
  and all rows). It shows `col-resize` and highlights on hover.
- R3: Dragging the handle moves the border with the pointer, within the limits of R1.
- R4: Double-clicking the handle restores the default.
- R5: The ratio applies to every `KVTable` and survives a restart.
- R6: A saved `kvKey` that is not a finite number loads as the default; out of range is clamped.
- R7: Checkbox and delete columns stay 30 px; inputs, the part-type select and file buttons keep
  working.

## Architecture
- `src/lib/layout.ts` NEW, pure:
  - `KV_KEY_DEFAULT = 1 / 2.4`, `KV_KEY_MIN = 0.15`, `KV_KEY_MAX = 0.85`
  - `clampKvKey(value: unknown): number` — non-finite / non-number → default; else clamp.
  - `kvKeyFromPointer(clientX: number, left: number, width: number, lead: number, trail: number): number`
    — `clampKvKey((clientX - left - lead) / (width - lead - trail))`; returns the default when the
    usable width is ≤ 0.
- `AppState["layout"]` gains `kvKey: number`.
- `KVTable`:
  - `const kvKey = useApp((s) => s.layout.kvKey)`; `side = fixedKeys ? 0 : 30`.
  - template: `${side ? "30px " : ""}minmax(0,${kvKey}fr) minmax(0,${1 - kvKey}fr)${side ? " 30px" : ""}`.
  - root `div` gets `relative`; a handle `div role="separator" aria-orientation="vertical"` is
    absolutely positioned: `top:0; bottom:0; width:7px;`
    `left: calc(${side}px + (100% - ${2 * side}px) * ${kvKey} - 3px)`.
  - `onPointerDown`: same capture/move/stop shape as `Split.tsx:22-43`, calling
    `setLayout({ kvKey: kvKeyFromPointer(ev.clientX, rect.left, rect.width, side, side) })`
    with the table root's rect. `onDoubleClick`: `setLayout({ kvKey: KV_KEY_DEFAULT })`.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/lib/layout.ts` | ratio limits and pointer maths | NEW |
| `src/store/app.ts:95,191` | `layout` type and default | modify: add `kvKey` |
| `src/store/persist.ts:189-193` | layout load | modify: read `kvKey` through `clampKvKey` |
| `src/components/ui/KVTable.tsx:56-61` | column template, table root | modify: ratio + handle |
| `src/components/ui/Split.tsx:22-64` | drag pattern to copy | read only |
| `tests/ui.test.ts` | — | add `describe("kv columns")` |

## Implementation steps
1. `src/lib/layout.ts`: constants, `clampKvKey`, `kvKeyFromPointer`.
2. `tests/ui.test.ts`: `describe("kv columns")` — pointer at the middle of a 660 px table with
   30 px sides → 0.5; pointer left of the table → 0.15; right of it → 0.85; `lead = trail = 0`
   case; width 60 with 30 px sides (usable width 0) → default; `clampKvKey` of `NaN`, `"0.5"`,
   `undefined` → default, of `2` → 0.85.
3. `src/store/app.ts`: `layout: { sidebar: number; response: number; kvKey: number }` and the
   initial value `kvKey: KV_KEY_DEFAULT`.
4. `src/store/persist.ts:189`: default `kvKey: KV_KEY_DEFAULT`; when `saved.layout.kvKey` is a
   number, `layout.kvKey = clampKvKey(saved.layout.kvKey)`.
5. `src/components/ui/KVTable.tsx`: build the template from `kvKey`; add `relative` to the root.
6. `src/components/ui/KVTable.tsx`: add the handle element and its drag / double-click handlers
   as described; a `ref` on the root gives the rect.

## Todo list
- [x] `src/lib/layout.ts` + tests
- [x] `layout.kvKey` in store and persistence
- [x] Column template from `kvKey`
- [x] Drag handle with reset

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing, and the `kv columns` tests are listed as passed
- [x] `npm run dev`, Params tab: dragging the Key/Value border moves it with the pointer and stops
      near 15 % and 85 %; header and rows stay aligned
- [ ] Headers, Body → form-data, Body → x-www-form-urlencoded and the environment variables
      dialog show the same ratio without being dragged
- [x] Double-click on the handle restores the original split; reloading the page keeps a dragged one
- [ ] A URL with `/:id` shows the Path variables table with the handle on its border (no side columns)
- [ ] Clicking into the key and value inputs next to the border still focuses them

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| The 7 px handle covers the edge of the inputs / the part-type select beside the border | medium | low | 3 px per side only; shrink to 5 px if the select is hard to hit |
| Every pointer move re-renders all rows through the store | low | low | Same as `Split`; tables are small; persistence is debounced 400 ms (`persist.ts:25`) |
| Handle position drifts from the real border (borders, rounding) | low | low | Both use the same `kvKey`; the `calc()` mirrors the grid's free-space maths |
| Narrow dialog tables make one column unusable at an extreme ratio | low | low | 0.15–0.85 limits; double-click reset |

## Security considerations
- n/a for authz, secrets and network. `layout.kvKey` is read from a user-editable file and is
  type-checked and clamped (R6) before it reaches a CSS string, so no arbitrary text is
  interpolated into `style`.

## Next steps
- Phase 03. Nothing from this phase is required by it.
