# Phase 02 — Local (current) values

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: none (independent of 01 and 03)
- Docs/research: [research-01](research/research-01-codebase.md) "Variables", "Persistence";
  roadmap `docs/decisions/20261117-next-features-roadmap.md` "1.1 — Local values"

## Overview
- Date: 2026-12-02
- Priority: high
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Each variable (globals, collection, environment) can have a per-machine current
  value stored in `local.json`. Resolution prefers it. Scripts (phase 05) write only here.

## Key insights
- `storeWrite("app","local",…)` writes `<appData>/local.json` with no Rust change
  (storage.rs:57-68, :91-97). Mock backend: localStorage `zman:app/local`.
- `persist.ts` `contents()` falls back to the state doc for unknown app ids (:274) → `local`
  needs an explicit branch, or it would be overwritten with the state doc.
- Two var-map assembly sites must agree: app.ts:566 and vars.tsx:18-23.
- Variables are keyed here by **variable row id** (`KV.id`, stable across renames), scoped by
  `globals` / `collection:<id>` / `environment:<id>`.
- `cloneCollection` gives new KV ids (tree.ts:99) → a duplicated collection starts without
  current values. Acceptable; documented.
- Exports (components/actions.ts `exportGlobalsFile`, `exportEnvironmentFile`; postman/export.ts)
  must keep writing only the shared value.

## Requirements
- R1: `local.json` shape `{ "version": 1, "values": { "<scope>": { "<kvId>": "<value>" } } }`;
  scope ∈ `globals`, `collection:<id>`, `environment:<id>`.
- R2: Resolution for each enabled row: `current ?? value`. Key set unchanged (a current value
  never makes a disabled row active). Same result in `send` and `useScopeVars`.
- R3: Setting current to `undefined` (Reset) removes the entry; empty string `""` is a valid
  current value and wins over the shared value.
- R4: Deleting a collection or environment drops its scope; deleting a variable row drops its
  entry (pruned on save of that scope and on load for ids that no longer exist).
- R5: `local.json` missing → empty; broken → backed up like other app docs (persist.ts:135-157)
  and treated as empty, with a problem message.
- R6: Variable tables (globals, environment, collection) show a "Current value" column:
  placeholder = shared value; typing sets current; a reset button clears it.
- R7: Postman environment/globals/collection exports contain shared values only.
- R8: Store API for later phases:
  `setLocalValue(scope: LocalScope, kvId: string, value: string | undefined): void`.

## Architecture
- `src/model/types.ts`: `export type LocalScope = "globals" | \`collection:${string}\` | \`environment:${string}\``;
  `export interface LocalValues { version: 1; values: Record<string, Record<string, string>> }`.
- `src/lib/variables.ts`: `withCurrent(rows: KV[]|undefined, current: Record<string,string>|undefined): KV[]|undefined`
  (maps value → current where present). Pure, tested.
- `src/store/app.ts`:
  - state `local: LocalValues`; actions `setLocalValue`; prune in `deleteCollection` (:279),
    `deleteEnvironment` (:393).
  - NEW exported selector `scopeVars(state, collectionId): VarMap` =
    `buildVarMap(withCurrent(globals, local["globals"]), withCurrent(coll.vars, local["collection:id"]), withCurrent(env.vars, local["environment:id"]))`.
    Used by `send` (replaces :566) and `useScopeVars` (vars.tsx:18-23, via `useApp` selectors).
- `src/store/persist.ts`: `readAppDoc("local")` in parallel reads (:159-165), validator
  `isLocalValues`, `Loaded.local`, `contents()` branch for `app/local`, subscriber
  `if (state.local !== prev.local) mark("app","local")`, prune ids not present at load.
- `KVTable`: optional prop `current?: { values: Record<string,string>; onChange(id: string, value: string|undefined): void }`
  → renders a third input column + reset icon. Column widths: key | value | current share the
  existing `layout.kvKey` split (key fraction), value/current split 50/50 of the remainder.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/model/types.ts` | types | add `LocalScope`, `LocalValues` |
| `src/lib/variables.ts` | resolution | add `withCurrent` |
| `src/store/app.ts:24-180,264-404,559-570` | state/actions/send | add `local`, `setLocalValue`, `scopeVars`, pruning |
| `src/components/vars.tsx:18-23` | highlight vars | use current values |
| `src/store/persist.ts:42-55,100-224,256-339` | load/save | `local` doc |
| `src/components/ui/KVTable.tsx` | table | optional current column |
| `src/components/dialogs/VariablesDialog.tsx:67` | globals/env editor | pass `current` |
| `src/components/dialogs/CollectionDialog.tsx:87` | collection vars | pass `current` |
| `README.md` | data docs | `local.json` row + "current values are not exported" |
| `tests/core.test.ts` | `withCurrent`, `scopeVars` | extend |
| `tests/local.test.ts` | store + persist round-trip | NEW |

## Implementation steps
1. Types + `withCurrent` + unit tests (R2, R3).
2. Store: `local` state (default `{version:1, values:{}}`), `setLocalValue`, `scopeVars`,
   pruning in delete actions; switch `send` to `scopeVars`.
3. `useScopeVars` uses the same inputs (selectors for `local` scopes) → shared pure function.
4. persist.ts: load (validate, prune unknown ids, broken-file backup), save branch, subscriber.
5. Test persist round-trip with a fake backend object implementing `storeRead/storeWrite/storeList`
   (the backend interface, src/backend/index.ts:16-37) — real persist code, in-memory storage.
6. KVTable `current` column + VariablesDialog + CollectionDialog wiring.
7. Check exports untouched (add an assertion test: set a current value, export env → shared value).
8. README updates.

## Todo list
- [x] types + withCurrent + tests
- [x] store local state, setLocalValue, scopeVars, pruning, send uses scopeVars
- [x] useScopeVars aligned
- [x] persist load/save/prune/broken backup
- [x] tests/local.test.ts round-trip
- [x] KVTable current column, dialogs wired
- [x] export test (shared only)
- [x] README

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0; new tests in `tests/local.test.ts` and `tests/core.test.ts` pass, 0 failing
- [ ] Browser preview: set env var `token` shared `a`, current `b` → request URL `{{token}}`
      sends `b`; Reset → sends `a`; reload page → current value still `b` (before reset)
- [x] `localStorage["zman:app/local"]` contains the value; `zman:environments/<id>` does not
- [x] Export environment → file has shared value `a` only

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `contents()` fallback writes state doc into local.json | high if missed | med | explicit branch + round-trip test |
| Three columns too narrow in dialogs | med | low | reuse resize handle; current column optional per table |
| Highlighting and send disagree | low | med | single `scopeVars` pure function used by both |
| Orphan values after variable deletion elsewhere | med | low | prune on load and on scope save |

## Security considerations
- Current values are plain text in `local.json` like everything else (README already says so);
  the gain is they are never in collection/environment files or exports.
- `local.json` must be listed as per-machine (not synced) in README.
- No new input surface beyond existing text inputs.

## Results (2026-12-02)
- Helpers live in `src/lib/localValues.ts` (not `variables.ts`); tests in `tests/local.test.ts`
  only (none added to `core.test.ts`).
- Stale entries are pruned on load and whenever `local.json` is written.
- Browser preview check not run (no browser on the dev machine); the localStorage criterion is
  covered by the persistence test through the real mock backend.

## Next steps
- Phase 05 applies script variable writes through `setLocalValue` (and creates shared rows with
  empty value when a script sets an unknown name).
