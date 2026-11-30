# App zoom, resizable key/value columns, auto-save on tab close

- Created: 2026-11-29 17:19
- Mode: fast (TypeScript-only changes on existing patterns; one capability line; no new dependency)
- Source: direct request

## Goal

- The whole UI can be zoomed in and out (shortcuts + Settings), and the level survives a restart.
- The border between the Key and Value columns of every key/value table can be dragged.
- Closing a tab never asks: unsaved changes are saved to the tab's request, then the tab closes.

## Decisions already made (by the user)

- Close with unsaved changes → **save, then close**. A tab that belongs to no collection has
  nowhere to be saved, so it is closed and its changes are dropped.
- Applies to **every** close path: X button, middle click, Ctrl/Cmd+W, context menu Close,
  Close others, Close all.

## Scope

In:
- Native webview zoom driven from TypeScript, `settings.zoom`, Ctrl/Cmd `+` `-` `0`, Settings row.
- One shared key-column fraction (`layout.kvKey`) for all `KVTable`s, drag handle, double-click reset.
- `requestCloseTab` auto-saves; the "Unsaved changes" dialog and `closeAfter` are removed.

Out:
- Ctrl+mouse-wheel / pinch zoom.
- Per-table or per-tab column widths; resizing the checkbox/delete columns.
- A setting to bring the confirmation back; undo for a discarded scratch tab.
- Any Rust code change (only `capabilities/default.json` changes).

## Phases

| # | Phase | Status | File |
|---|---|---|---|
| 01 | App zoom | done | [phase-01-app-zoom.md](phase-01-app-zoom.md) |
| 02 | Resizable key/value columns | done | [phase-02-kv-column-resize.md](phase-02-kv-column-resize.md) |
| 03 | Auto-save on tab close | done | [phase-03-autosave-on-close.md](phase-03-autosave-on-close.md) |

Status: pending | done | blocked

The phases are independent; the order puts the only part that cannot be fully checked in the
browser preview (native zoom) first.

## Commands

- `npm run typecheck` — `tsc --noEmit`
- `npm test` — `vitest run`, tests in `tests/*.test.ts`, node environment
- `npm run dev` — browser preview on the mock backend, http://localhost:1420
- `node_modules/` is not installed in this checkout: run `npm ci` first.

## Open questions

1. Native zoom can only be confirmed in the desktop app. CI builds the app crate only for
   version tags (`.github/workflows/build.yml`), and the decision record says Rust is not
   compiled on the dev machine. How should phase 01 be confirmed natively: `npm run tauri dev`
   on the Mac (cargo is installed there), or a tagged CI build?
2. Auto-save on close gives no feedback. Is a silent save fine, or should a short toast
   ("Saved <name>") appear? The plan assumes silent.
