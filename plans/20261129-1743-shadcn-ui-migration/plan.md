# Move the UI to shadcn/ui (neutral, compact look)

- Created: 2026-11-29 17:43
- Mode: hard (new dependencies, every screen touched, several days of work)
- Source: direct request
- Research: [shadcn docs](research/research-01-shadcn-docs.md) · [UI inventory](research/research-02-ui-inventory.md)

## Goal

Every control in zman is a shadcn/ui component living in `src/components/ui/`, themed by one
neutral token set (light and dark) at a compact density. The hand-written `.btn`, `.icon-btn`,
`.input`, `.label`, `.menu*` classes and the old colour variables are gone.

## Decisions already made (by the user)

- Framework: **shadcn/ui** (Radix base — the app already uses Radix, Tailwind v4, lucide).
- Scope: **the whole UI**, in phases that each leave a working app.
- Look: **neutral and compact** — grey surfaces, thin borders, one accent colour, high density.

## Scope

In:
- `@/` alias, `components.json`, `cn` helper, shadcn tokens, `.dark` class switch.
- Buttons, tooltips, form controls, dialogs, menus, tabs, toasts, sidebar, tab bar, tables.
- CodeMirror, `KVTable`, `VarInput`, `Split` re-themed on the new tokens (kept as custom code).
- Removal of the old classes, old variables and unused Radix packages. README note.

Out:
- Layout redesign (pane arrangement, new screens, new features, command palette).
- Replacing `Split` with `react-resizable-panels`, toasts with Sonner, DnD with a library.
- shadcn `Sidebar`, `Data Table`, `Form`/react-hook-form, charts, animations beyond the defaults.
- Web fonts or anything loaded from the network at run time. Any Rust change.
- Visual regression tooling.

## Phases

| # | Phase | Status | File |
|---|---|---|---|
| 01 | Foundation: alias, init, tokens, dark class | pending | [phase-01-foundation.md](phase-01-foundation.md) |
| 02 | Buttons and tooltips | pending | [phase-02-buttons-tooltips.md](phase-02-buttons-tooltips.md) |
| 03 | Form controls | pending | [phase-03-form-controls.md](phase-03-form-controls.md) |
| 04 | Dialogs, menus, toasts | pending | [phase-04-overlays.md](phase-04-overlays.md) |
| 05 | Tabs, sidebar, tab bar, tables | pending | [phase-05-navigation.md](phase-05-navigation.md) |
| 06 | Editors, key/value table, cleanup | pending | [phase-06-editors-cleanup.md](phase-06-editors-cleanup.md) |

Status: pending | done | blocked

Order: the unknowns (what the CLI really writes, how the tokens render) are all in phase 01.
Phases 02–05 depend only on 01 and on each other in order; 06 removes what they stop using.

## Commands

- `npm run typecheck` · `npm test` (105 passing today) · `npm run build` · `npm run dev` (preview)
- `cargo check --manifest-path src-tauri/Cargo.toml` (worked on the Mac on 2026-11-29)

## Preconditions

- Commit the zoom / column-resize / auto-save work first: this plan's line numbers are taken
  from that tree, and the migration should start from a clean `git status`.

## Open questions

1. Accent colour: the plan keeps today's indigo (`#4f46e5` light / `#6366f1` dark) as the single
   accent on neutral greys. Keep indigo, or switch (blue, or shadcn's near-black primary)?
2. The desktop app has only been run on Ubuntu (decision record 2026-11-17). Who checks each
   phase in the real webviews (WebKitGTK, WKWebView), and when — per phase or once at the end?
3. Native `<select>` → Radix `Select` changes behaviour slightly (custom popup, type-ahead instead
   of the OS list). Fine for all 13, or keep native for some (e.g. the per-row Text/File select)?
