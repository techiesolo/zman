# Phase 01 — App zoom

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: none
- Docs/research: Tauri 2.12 source in the local cargo registry
  (`tauri-2.12.5/build.rs:142`, `src/webview/plugin.rs:121`, `src/webview/mod.rs:1115-1121`)

## Overview
- Date: 2026-11-29
- Priority: medium
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Zoom the whole UI with Ctrl/Cmd `+` / `-` / `0` and from Settings; keep the level
  in `settings.zoom`.

## Key insights
- Styling mixes rem (Tailwind spacing) with hard px (`text-[13px]`, `body { font-size: 13px }` at
  `src/index.css:111-118`), so scaling the root font size would zoom only part of the UI.
- CSS `zoom` on `<html>` skews `getBoundingClientRect` vs pointer coordinates, which
  `src/components/ui/Split.tsx:26-34` and Radix menus depend on. Native webview zoom keeps layout
  coordinates consistent → use native zoom.
- Tauri exposes it to the page as `getCurrentWebview().setZoom(factor)` (`@tauri-apps/api/webview`,
  already a dependency). It needs the permission `core:webview:allow-set-webview-zoom`; the
  command is `set_webview_zoom` (`tauri-2.12.5/build.rs:142`).
- Tauri's own `zoomHotkeysEnabled` is not used: 20 % steps, range 20–1000 %, nothing persisted
  (`tauri-2.12.5/src/webview/scripts/zoom-hotkey.js`). It stays off so keys are not handled twice.
- The UI reaches the system only through `Backend` (`src/backend/index.ts:16-36`), with a browser
  mock (`src/backend/mock.ts:127`). Zoom goes through the same interface.
- Settings load already merges saved values over defaults (`src/store/persist.ts:210`) and any
  change to `settings` is persisted (`src/store/persist.ts:321`): a new field needs no migration.
- `useShortcuts` returns early when Shift is held (`src/App.tsx:32`); `+` is Shift+`=` on most
  layouts, so zoom keys must be handled before that check.
- `useTheme` (`src/App.tsx:13-27`) is the pattern for "apply a setting as a side effect".

## Requirements
- R1: `Settings.zoom` is a number, default `1`, always within 0.5–2.0 in steps of 0.1.
- R2: Ctrl/Cmd + `=` or `+` raises zoom one step; Ctrl/Cmd + `-` lowers it; Ctrl/Cmd + `0` sets 1.
  They work with or without Shift, and while a dialog is open.
- R3: The Settings dialog has a "Zoom" row: `−` button, current percentage, `+` button, "Reset".
  `−`/`+` are disabled at the limits.
- R4: Changing `settings.zoom` applies it to the window at once; on start the saved level is applied.
- R5: A saved value that is not a finite number, or is out of range, loads as a clamped value
  (non-number → 1).
- R6: If the backend rejects the zoom call, one error toast appears and the app keeps working.

## Architecture
```
key / Settings row ─► app.updateSettings({ zoom: stepZoom(zoom, ±1) })
                               │ settings.zoom (persisted in app/state)
                      useZoom() effect in App ─► backend.setZoom(zoom)
                                                   ├─ tauri: getCurrentWebview().setZoom(zoom)
                                                   └─ mock : document.documentElement.style.zoom
```
- `src/lib/zoom.ts` NEW, pure:
  - `ZOOM_MIN = 0.5`, `ZOOM_MAX = 2`, `ZOOM_STEP = 0.1`
  - `clampZoom(value: unknown): number` — non-finite / non-number → 1; else clamp and round to 1 decimal.
  - `stepZoom(current: number, direction: 1 | -1): number` — `clampZoom(current + direction * ZOOM_STEP)`.
- `Backend.setZoom(factor: number): Promise<void>` — new member.
- The mock's CSS `zoom` is a rough preview only; it is not the shipped behaviour.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/lib/zoom.ts` | zoom limits and stepping | NEW |
| `src/model/types.ts:167-181` | `Settings`, `DEFAULT_SETTINGS` | modify: add `zoom` |
| `src/store/persist.ts:210` | settings load | modify: clamp `zoom` |
| `src/backend/index.ts:16-36` | `Backend` interface | modify: add `setZoom` |
| `src/backend/tauri.ts` | native backend | modify: implement `setZoom` |
| `src/backend/mock.ts:127` | browser mock | modify: implement `setZoom` |
| `src/App.tsx:13-57` | theme effect, shortcuts | modify: `useZoom`, zoom keys |
| `src/components/dialogs/SettingsDialog.tsx:70-77` | Settings rows | modify: add Zoom row |
| `src-tauri/capabilities/default.json` | webview permissions | modify: add zoom permission |
| `tests/ui.test.ts` | — | NEW |

## Implementation steps
1. `src/lib/zoom.ts`: add the constants, `clampZoom`, `stepZoom`.
2. `tests/ui.test.ts`: `describe("zoom")` — steps up/down from 1; stops at 0.5 and 2; no float
   drift after ten steps up then ten down (back to exactly 1); `clampZoom` of `NaN`, `"1.5"`,
   `undefined`, `Infinity` → 1; of `9` → 2; of `0.01` → 0.5.
3. `src/model/types.ts`: add `zoom: number` to `Settings` and `zoom: 1` to `DEFAULT_SETTINGS`.
4. `src/store/persist.ts:210`: after merging, set `settings.zoom = clampZoom(settings.zoom)`.
5. `src/backend/index.ts`: add `setZoom(factor: number): Promise<void>` with a doc comment.
6. `src/backend/tauri.ts`: `setZoom: (factor) => getCurrentWebview().setZoom(factor)`, importing
   `getCurrentWebview` from `@tauri-apps/api/webview`.
7. `src/backend/mock.ts`: `setZoom: async (factor) => { document.documentElement.style.zoom = String(factor); }`.
8. `src-tauri/capabilities/default.json`: add `"core:webview:allow-set-webview-zoom"` to
   `permissions`; extend `description` to say the window may also set its own zoom.
9. `src/App.tsx`: add `useZoom()` next to `useTheme()` — effect on `settings.zoom` calling
   `backend.setZoom(zoom).catch(...)` with an error toast; call it in `App`. `App` renders nothing
   until `ready`, but hooks run before that return: skip the call while `ready` is false so the
   default 1 is not applied before the saved value loads.
10. `src/App.tsx` `useShortcuts`: before the Shift check, when Ctrl/Cmd is held without Alt, map
    `event.key` `=`/`+` → step up, `-`/`_` → step down, `0` → reset; `preventDefault`; return.
11. `src/components/dialogs/SettingsDialog.tsx`: add `<Row title="Zoom" hint="Ctrl/Cmd with + and − also zooms; Ctrl/Cmd+0 resets.">`
    after Theme, using the existing `btn btn-sm` classes and `Math.round(zoom * 100)%`.

## Todo list
- [x] `src/lib/zoom.ts` + tests
- [x] `Settings.zoom` + clamp on load
- [x] `Backend.setZoom` in interface, tauri, mock
- [x] Capability permission
- [x] `useZoom` + shortcuts in `App.tsx`
- [x] Zoom row in Settings

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing, and the `zoom` tests are listed as passed
- [x] `grep -c "core:webview:allow-set-webview-zoom" src-tauri/capabilities/default.json` prints `1`
- [x] `git diff --stat -- src-tauri/src src-tauri/core` prints nothing (no Rust change)
- [x] `npm run dev`: Ctrl/Cmd `+` three times → Settings shows 130 %; reload the page → still 130 %;
      Ctrl/Cmd+`0` → 100 %; `−` is disabled at 50 %, `+` at 200 %
- [ ] Desktop app (see open question 1): same checks; sidebar and response dividers still follow
      the pointer at 150 %; a context menu opens under the pointer at 150 %

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Permission identifier wrong → app crate fails to build, seen only on a tag build (CI `test` job builds `zman-core` only) | low | high | Identifier taken from Tauri 2.12.5 source; run `cargo check --manifest-path src-tauri/Cargo.toml` where a toolchain exists before tagging |
| Native zoom behaves differently on WebKitGTK and WKWebView | medium | medium | Both map to the engine's page zoom; confirm on both machines; R6 keeps the app usable if the call fails |
| Browser steals Ctrl/Cmd `+`/`-` in the preview | low | low | `preventDefault` in the handler; preview is a dev aid |
| At 200 % and the 900 px minimum width the layout is cramped | medium | low | Max is capped at 2.0; reset is one key away |
| `style.zoom` not in the TS DOM typings | low | low | Use `style.setProperty("zoom", ...)` if `tsc` complains |

## Security considerations
- One new webview permission: `set_webview_zoom`. It changes only the page's own scale: no file,
  network or window-management access. Capability stays scoped to the `main` window.
- `settings.zoom` comes from a user-editable JSON file: it is validated and clamped on load (R5),
  so a hand-edited value cannot make the UI unusable (e.g. 0 or 50).

## Next steps
- Phase 02. Nothing from this phase is required by it.
