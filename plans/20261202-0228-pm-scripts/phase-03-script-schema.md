# Phase 03 — Script schema, migration, Postman round-trip

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: none (independent of 01, 02)
- Docs/research: [research-01](research/research-01-codebase.md) "Postman", "Model / tabs";
  decision record "Schema (one-way door)"

## Overview
- Date: 2026-12-02
- Priority: high
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Scripts become first-class data on collection, folder and request; imported and
  existing collections are migrated from `postman.event`; export writes them back. Adds the
  trust flag and a collection file format version. No execution yet.

## Key insights
- `passthroughOf()` import.ts:182-194 keeps `event` and counts scripts; three call sites
  (:141, :212, :226). Export writes `event` at export.ts:21, :38, :42.
- Tests pin today's behaviour: postman.test.ts:115-128 (warning text), :220-224 (exported
  login event equals source), :226-233 (import(export(x)) == x).
- Request scripts go in `RequestDef` (tabs edit `RequestDef`; dirty check app.ts:655-669 and
  `saveTab` :525-528 then work unchanged). `persist.ts:175` merges drafts shallowly →
  `scripts` default must be filled for old drafts and history entries.
- Postman `exec` may be `string` or `string[]`; an `exec: [""]` event (fixture :347-357) is
  "no script".
- Collection files have no version (persist.ts:17-25). Existing collections already on disk hold
  scripts only in `postman.event` → migrate on load (idempotent).

## Requirements
- R1: Types: `export interface Scripts { pre: string; post: string }`;
  `RequestDef.scripts: Scripts`; `FolderItem.scripts?: Scripts`; `Collection.scripts?: Scripts`;
  `Collection.trusted?: boolean`; `Collection.format?: 2` (absent = 1).
- R2: Import: `prerequest` → `pre`, `test` → `post` (exec array joined with `\n`; string kept);
  multiple events of the same listen are joined with `\n\n`; these events are removed from
  `postman.event`, other listens stay. Imported collections get `trusted: false`.
- R3: Load migration (persist.ts) for collections with `format` absent: same lift as R2 on every
  node, set `format: 2`; `trusted` stays absent (= untrusted). Running it twice changes nothing.
- R4: Export: non-empty `pre`/`post` → `{ listen, script: { type: "text/javascript", exec: lines } }`
  where `lines = code.split("\n")`; appended after remaining passthrough events. Empty scripts
  emit nothing. `trusted` and `format` are never exported.
- R5: Round trip: import(export(x)) deep-equals x after stripping ids (existing test :226-233
  keeps passing); the fixture's Login test script survives import → export unchanged as `exec`.
- R6: `newCollection()` → `trusted: true, format: 2`; `emptyRequest()` → `scripts: {pre:"",post:""}`;
  `newFolder()` → no `scripts` (absent = empty).
- R7: Import warning text changes to: "`N item(s)` have pre-request or test scripts. Scripts run
  only after you trust the collection." (update test :115-128).
- R8: cURL import/export, CodeDialog and history ignore scripts (no behaviour change).
- R9: `cloneItem` / `cloneCollection` copy scripts; duplicate collection keeps `trusted` value.

## Architecture
- `src/lib/postman/scripts.ts` (NEW): `liftScripts(event: unknown): { scripts: Scripts|undefined; rest: unknown[]|undefined }`
  and `lowerScripts(scripts: Scripts|undefined, rest: unknown): unknown[]|undefined`. Pure.
- import.ts: `passthroughOf` uses `liftScripts`; still increments `tally.scripted` when lifted
  scripts are non-empty.
- export.ts: three sites use `lowerScripts`.
- persist.ts `loadAll` (:169 area): `migrateCollection(c)` → walks items, lifts, sets `format: 2`;
  marks the collection dirty so the migrated file is written once.
- Draft/history defaults: `{...emptyRequest(), ...raw.draft, scripts: {...empty, ...raw.draft.scripts}}`.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/model/types.ts:42-92` | types | add `Scripts`, fields |
| `src/model/factory.ts:30-52` | constructors | defaults |
| `src/lib/postman/scripts.ts` | lift/lower | NEW |
| `src/lib/postman/import.ts:111-226` | import | use lift, trusted false, warning text |
| `src/lib/postman/export.ts:21,38,42` | export | use lower |
| `src/store/persist.ts:160-180` | load | migration, draft/history defaults |
| `src/lib/tree.ts:80-105` | clone | keep scripts/trusted |
| `src/components/dialogs/CollectionDialog.tsx:19-21,113-121` | `hasScripts` warning | read `scripts`, update text |
| `tests/postman.test.ts` | import/export | update + new cases |
| `tests/fixtures/scripts.postman_collection.json` | fixture | NEW: collection/folder/request pre+post, legacy `tests[]`, `pm.test`, multiple events, non-script listen |
| `tests/migrate.test.ts` | load migration | NEW |

## Implementation steps
1. Types + factory defaults; fix typecheck fallout (spread sites that build `RequestDef`).
2. `scripts.ts` lift/lower + unit tests (string vs array exec, empty `[""]`, multiple events,
   unknown listen kept, order preserved).
3. Import/export wiring; new fixture; update tests :115-128 and :220-224 expectations.
4. persist.ts migration + defaults; `tests/migrate.test.ts` with an in-memory backend and an
   old-format collection JSON (scripts in `postman.event`) → loaded has `scripts`, `format: 2`,
   dirty write emitted once; loading the written result again is a no-op.
5. clone, CollectionDialog warning text.

## Todo list
- [x] types + factory
- [x] lift/lower + tests
- [x] import/export + fixture + updated tests
- [x] load migration + defaults + migrate tests
- [x] clone + CollectionDialog text

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing; round-trip test (postman.test.ts:226-233) still passes
- [x] New fixture: import → export → `event` arrays deep-equal the source for prerequest/test
      (modulo the `type` field) and the non-script listen is preserved
- [ ] Browser preview: import shop-api fixture → Login request's data has `scripts.post`
      containing `pm.environment.set("token"`

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Migration loses or duplicates scripts on disk (one-way) | low | high | idempotency test; migration only removes events it moved into `scripts` in the same write |
| Old app version opens migrated files | low | med | old version ignores unknown fields but loses scripts on export; note in release notes (no downgrade support) |
| Shallow merges miss `scripts` default → runtime `undefined` | med | med | typecheck + defaults in persist; tests load an old draft |
| Joining multiple events changes Postman semantics | low | low | rare; documented |

## Security considerations
- `trusted` defaults to untrusted for every imported or pre-existing collection; only
  collections created in zman start trusted.
- `trusted` is never exported, so a crafted Postman file cannot mark itself trusted.
- No code runs in this phase.

## Results (2026-12-02)
- Migration runs in memory on every load (idempotent) instead of rewriting files at load time:
  an old-format file is rewritten the next time its collection changes. Avoids writing files the
  user did not touch.
- Open tabs and history entries without `scripts` take the saved request's scripts on load, so an
  old draft is not marked dirty and saving it cannot drop the scripts.
- Pure helpers in `src/store/migrate.ts`; tests in `tests/migrate.test.ts` (incl. a load test
  through the real persistence code).
- Browser preview criterion not run (no browser); the same import is covered by
  `tests/postman.test.ts`.

## Next steps
- Phase 04 consumes `Scripts`; phase 05 adds the editors and the trust prompt.
