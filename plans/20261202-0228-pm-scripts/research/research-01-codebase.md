# Research 01 — Codebase integration points

Read 2026-12-02 at commit 3328f37. Paths relative to repo root.

## Send pipeline — `send(tabId)` src/store/app.ts:559-615
- 562 guard (tab missing / already sending) → 564 `tabContext` → 565 active env →
  566 `buildVarMap(globals, collection.variables, env.variables)` → 567 `effectiveAuth` →
  576 `buildRequest` (throw → `error:{kind:"invalidRequest"}`, no history, 578-582) →
  585-586 `sendId=newId()`, `sending:true` → 588-600 history `record()` →
  602 `current()` stale check → 605 `backend.send` → 607 success / 609-613 failure.
- `TabRuntime` app.ts:43-51, `IDLE` :51. ResponseViewer reads it at :95-105.
- Cancel: `cancel(tabId)` :616-619 and `closeTab` :485 call `backend.cancel(sendId)`.
- Pre hook goes between 567 and 576; `sendId`/`sending` must move above it so Cancel and the
  stale check cover a running script. Post hook goes after 606 (`if (!current()) return`).
- `buildRequest` (src/lib/buildRequest.ts:67) is pure; CodeDialog.tsx:20-30 already reuses the
  tabContext → effectiveAuth → buildRequest sequence. A runner can share a factored helper.

## Variables
- `VarMap = Map<string,string>` src/lib/variables.ts:3; `buildVarMap(...scopes)` :6-14 (later wins,
  enabled && key!==""). `resolveVariables` :36-51. Dynamic vars :16-22.
- Two assembly sites that must stay identical: app.ts:566 and `useScopeVars` src/components/vars.tsx:18-23
  (used by App.tsx:134, CodeDialog.tsx:18, CollectionDialog.tsx:27).
- Editing: VariablesDialog.tsx:14-85 (globals/environment), CollectionDialog.tsx:89-90 (collection).
  Store actions: `updateCollection` :264, `updateEnvironment` :376, `setGlobals` :404,
  `deleteCollection` :279, `deleteEnvironment` :393.
- Folders have no variables (types.ts:71-79).

## Persistence — src/store/persist.ts
- Docs: `collections/<id>`, `environments/<id>`, `app/globals|history|state` (:17-25).
- `loadAll` :100-224; `readAppDoc(id)` :135-157 (broken file → `<id>-broken-<ts>` backup);
  parallel reads :159-165; normalisation by defaults (:169 `auth ??=`, :175 shallow draft merge,
  :202 settings merge). `StateDoc.version` written, never read. No migrations exist.
- Writes: dirty set + 400 ms debounce, serial `flush` :277-301; `contents()` :263-275 — final
  fallback :274 returns the state doc for any other app id → `local` needs its own branch.
  Subscriber :319-336 compares references. `flushNow` on window close (:338).
- Rust storage (src-tauri/core/src/storage.rs): ids `[A-Za-z0-9_-]{1,128}` (:57-68), `app` kind
  maps to data root (:91-97), atomic writes. **`storeWrite("app","local",…)` works with no Rust change.**
- Mock backend: localStorage `zman:<kind>/<id>` (mock.ts:132-143).

## Tree helpers — src/lib/tree.ts
- `locate(collection,id)` :13-26 → `{item, ancestors}` outermost first (= script order).
- `walk` :41, `findRequest` :28, `cloneItem/cloneCollection` :80/:99.
- `tabContext` app.ts:643-649 → `{collection, ancestors, name, saved}` or null (scratch tab).

## Postman
- import.ts: `passthroughOf()` :182-194 keeps `event`, counts `scripted` via `hasScript()` :173-180
  (`exec` string or string[]). Call sites :141 (collection), :212 (folder), :226 (request).
  Warning text :145-149.
- export.ts writes `event` at :21 (collection), :38 (folder), :42 (request).
- Tests pinning behaviour: postman.test.ts:115-128 (warning text), :220-224 (exported login
  event equals source), :226-233 (import(export(x)) == x — migration must be idempotent).
- Fixture `shop-api.postman_collection.json`: Login test script uses `pm.response.json()` and
  `pm.environment.set("token", …)` (:15-25); collection prerequest `exec: [""]` (:347-357).
  No fixture uses `pm.test`/`pm.expect`/legacy `tests[]`.
- Other script hints: CollectionDialog.tsx:19-21,113-121 (`hasScripts` warning), README :34-35.

## Model / tabs
- `RequestItem` types.ts:62-69, `FolderItem` :71-79, `Collection` :83-92, `RequestDef` :42-53.
- Factories src/model/factory.ts: `emptyRequest` :30, `newRequestItem` :42, `newFolder` :46,
  `newCollection` :50.
- Tabs edit `tab.draft: RequestDef`; dirty check compares RequestDefs (app.ts:655-669);
  `saveTab` replaces `item.request` (:525-528). Scripts kept on `RequestItem` would sit outside
  draft/dirty/save → put request scripts in `RequestDef`.

## UI
- RequestEditor.tsx: `Section` :22, `sections` :117-122, `TabStrip` :236-242, blocks :245-307,
  edits via `update()` → `updateDraft` :79.
- CodeEditor.tsx: `"javascript"` supported (:14, :77). Autocomplete off (:149).
- ResponseViewer.tsx: `Section` :24, local state :167, strip :182-234, blocks :236/:311/:328.
  Only renders with a response; pre-send errors go in outer states :140-162.
- CollectionDialog.tsx: sections `general|auth|variables` :17,:41-45; collection + folder.
- Dialogs: `DialogState` app.ts:53-66; `Dialogs.tsx` switch :13-37; `confirm` dialog is always
  destructive and has no cancel callback (SaveDialogs.tsx:122-147) → new dialog type for trust.

## Tests / build
- Vitest node env (vite.config.ts:19-22), tests/*.test.ts. Store tests stub `globalThis.window`
  then import the store (tabs.test.ts:9-12). No DOM tests.
- CI (.github/workflows/build.yml): every push/PR → npm ci, typecheck, test, cargo test core.
  Installer bundle job only on `v*` tags.
- vite.config.ts: no worker/wasm config; `build.target: "safari15"`.
- CSP (src-tauri/tauri.conf.json:25-34): `script-src 'self'`, no `worker-src`,
  `connect-src ipc: http://ipc.localhost`. CSP is not applied under `npm run dev`.
- `npm` is not on PATH in the agent shell: `export PATH=~/.nvm/versions/node/v24.22.1/bin:$PATH`.
