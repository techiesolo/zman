# Phase 02 — Buttons and tooltips

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: phase-01
- Docs/research: [research-02](research/research-02-ui-inventory.md) §1

## Overview
- Date: 2026-11-29
- Priority: high
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Replace every `.btn*` / `.icon-btn` button with shadcn `Button`, and every
  `title=` tooltip on a control with shadcn `Tooltip`.

## Key insights
- ~40 `.btn` and ~20 `.icon-btn` buttons across 15 files; variants in use: default (outlined),
  `btn-primary` 8, `btn-sm` 15, `btn-ghost` 2, `btn-danger` 1 (research-02 §1).
- Ad-hoc size overrides recur: `icon-btn h-6 w-6`, `h-5 w-5` (TabBar:76, BodyEditor:167) →
  these become named sizes instead of per-call overrides.
- The Save split button is two buttons with `rounded-r-none` / `rounded-l-none`
  (`RequestEditor.tsx:202-212`) → shadcn `ButtonGroup`.
- `Dropdown` and `WithContextMenu` pass their child to Radix with `asChild` (`Menu.tsx:44,57`),
  and `Modal` renders `Dialog.Close className="icon-btn"` (`Modal.tsx:27`): `Button` must forward
  refs/props (React 19 ref-as-prop is what shadcn components use, research-01 "React 19").
- Tooltips are native `title=` (~30). Three are not control tooltips and stay native: the
  tab `title` showing the full name (`TabBar.tsx:54`), the dynamic variable list on `VarInput`
  (`VarInput.tsx:67`), and the truncated file name (`KVTable.tsx:167`).
- Buttons that are icon-only already carry `aria-label`; shadcn `Tooltip` adds no accessible
  name, so the labels stay.
- Hover-revealed buttons rely on `opacity-0 group-hover:opacity-100` (`KVTable.tsx:195`,
  `Sidebar.tsx` `MoreButton`): keep those utilities on the new component.

## Requirements
- R1: `src/components/ui/button.tsx` (CLI) with variants `default` (primary), `outline`,
  `ghost`, `destructive`, `link` and sizes `default` 28 px, `sm` 24 px, `icon` 28 px,
  `icon-sm` 24 px, `icon-xs` 20 px; text 13 px (12 px for `sm`).
- R2: Mapping: `.btn` → `outline`; `.btn-primary` → `default`; `.btn-ghost` → `ghost`;
  `.btn-danger` → `destructive`; `.btn-sm` → `size="sm"`; `.icon-btn` → `ghost` + `icon`
  (`icon-sm` for `h-6 w-6`, `icon-xs` for `h-5 w-5`).
- R3: No `btn`, `btn-*` or `icon-btn` class remains in `src/**/*.tsx`.
- R4: Every control whose `title` explained the control shows a shadcn `Tooltip` with the same
  text; delay 400 ms; one `TooltipProvider` at the app root.
- R5: Disabled buttons, `type="submit" form="save-as"` (`SaveDialogs.tsx:44`), `autoFocus`,
  `aria-pressed` (`ResponseViewer.tsx:244`) and all `onClick` handlers behave as before.
- R6: The Save control is one `ButtonGroup` whose caret still opens the same dropdown.

## Architecture
- `button.tsx`, `button-group.tsx`, `tooltip.tsx` come from `npx shadcn add`; sizes and
  variants are edited in `button.tsx` (the file is ours).
- `src/components/ui/tip.tsx` NEW: `Tip({ label, children })` = `Tooltip` + `TooltipTrigger asChild`
  + `TooltipContent`, so call sites stay one line. Used at ≥ 25 sites → not a single-caller abstraction.
- `TooltipProvider delayDuration={400}` wraps the tree in `src/App.tsx` `App`.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/components/ui/button.tsx`, `button-group.tsx`, `tooltip.tsx` | shadcn components | NEW (CLI), sizes edited |
| `src/components/ui/tip.tsx` | tooltip shorthand | NEW |
| `src/App.tsx:86-121,137-140,165-185` | top bar, empty state, root | modify |
| `src/components/RequestEditor.tsx:186-221` | send / save / code buttons | modify |
| `src/components/ResponseViewer.tsx:113-130,190-282` | actions | modify |
| `src/components/BodyEditor.tsx:74,125-170` | actions | modify |
| `src/components/Sidebar.tsx` (14 buttons, 10 titles) | panels, rows | modify |
| `src/components/TabBar.tsx:22,76` | new tab, close | modify |
| `src/components/ui/KVTable.tsx:164-195`, `ui/bits.tsx:96`, `ui/Modal.tsx:27` | row actions, toast dismiss, close | modify |
| `src/components/dialogs/*.tsx` | footers and inline buttons | modify |

## Implementation steps
1. `npx shadcn@4.23.1 add button button-group tooltip --dry-run`, then without `--dry-run`.
   Note in this file whether imports come from `radix-ui` or `@radix-ui/react-*`.
2. `src/components/ui/button.tsx`: set variants and sizes per R1 using the phase-01 size scale.
3. `src/components/ui/tip.tsx`: add `Tip`.
4. `src/App.tsx`: wrap the app in `TooltipProvider`; convert its 6 buttons and 2 titles.
5. Convert file by file in this order, running `npm run typecheck` after each:
   `ui/Modal.tsx`, `ui/bits.tsx`, `ui/KVTable.tsx`, `TabBar.tsx`, `RequestEditor.tsx`
   (incl. `ButtonGroup`), `BodyEditor.tsx`, `ResponseViewer.tsx`, `Sidebar.tsx`,
   `dialogs/SaveDialogs.tsx`, `SettingsDialog.tsx`, `VariablesDialog.tsx`, `ImportDialog.tsx`,
   `CollectionDialog.tsx`, `CodeDialog.tsx`.
6. Leave the `.btn*` / `.icon-btn` CSS in `src/index.css` until phase 06 (other phases may
   still be mid-flight); nothing references it after this phase.

## Todo list
- [x] `button`, `button-group`, `tooltip` added and sized
- [x] `Tip` + `TooltipProvider`
- [x] All buttons converted (15 files)
- [x] All control tooltips converted

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing
- [x] `npm run build` exits 0
- [ ] `grep -rnE "className=\"[^\"]*\b(btn|icon-btn)\b" src --include=*.tsx` prints nothing
- [ ] `grep -rn "<button" src --include=*.tsx | grep -v "components/ui/"` lists only the
      deliberate unstyled ones: Sidebar view tabs, Sidebar link, Sidebar switch, Settings `Toggle`,
      `TabStrip` tab, ResponseViewer segmented control (they go in phases 03 and 05)
- [ ] `grep -rn " title=" src --include=*.tsx` lists only `TabBar.tsx` (tab name), `VarInput.tsx`,
      `KVTable.tsx` (file name), the iframe title and component props named `title`
- [ ] `npm run dev`: Send, Cancel, Save (both halves), Import, New, Done, Delete confirm all work;
      Ctrl/Cmd+Enter / S / T / W still work; hovering the Settings icon shows a tooltip after a
      short delay; Tab key focus shows a visible ring on buttons in both themes

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `asChild` triggers lose their ref and menus stop opening | medium | high | Check the dropdown and every context menu right after converting `Menu.tsx` consumers |
| Tooltip stays open over a menu or steals the first click | low | medium | Tooltip on the trigger wraps outside the menu trigger; verify on the Save caret and `MoreButton` |
| A converted button changes height and a toolbar row grows | medium | low | Sizes fixed in R1 match today's 30/26/20 px rows within 2 px; visual pass |
| A `type="submit"` default sneaks in (shadcn `Button` has no default `type`) | medium | medium | Keep explicit `type="button"` on every non-submit button |

## Security considerations
- No new input surface. Tooltip text is the same static strings; dynamic ones (`active.name`)
  are rendered as React text, never as HTML.

## Next steps
- Phase 03 replaces the remaining unstyled switch/segmented buttons and all inputs.
