# Phase 04 — Dialogs, menus, toasts

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: phase-01, phase-02
- Docs/research: [research-02](research/research-02-ui-inventory.md) §1–3

## Overview
- Date: 2026-11-29
- Priority: medium
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Rebuild `Modal` and `Menu` on shadcn `Dialog`, `AlertDialog`, `DropdownMenu`,
  `ContextMenu`, and restyle the toast stack on the new tokens.

## Key insights
- All 7 dialogs go through one wrapper, `Modal` (`ui/Modal.tsx`: props `title, onClose, width,
  tall, footer, children`); both menu kinds go through `Menu.tsx` with one `MenuEntry[]` type
  (2 dropdown sites, 5 context-menu sites). Keeping those two APIs means **no dialog or menu
  call site changes** in this phase.
- Dialogs are mounted only while open (`dialogs/Dialogs.tsx` switch on `store.dialog`) and
  render `Dialog.Root open`; closing unmounts at once, so exit animations do not play. That is
  today's behaviour and stays.
- `Modal` sets `aria-describedby={undefined}` (`Modal.tsx:21`) to silence Radix's missing
  description warning; shadcn `DialogContent` needs the same.
- Menus pass `onCloseAutoFocus={(e) => e.preventDefault()}` (`Menu.tsx:47,60`) so focus does not
  jump back to a row that a menu action just removed. Must be kept.
- `ConfirmDialog` (`SaveDialogs.tsx`) is a destructive confirmation → `AlertDialog` semantics
  (no outside-click dismiss).
- Toasts are store state (`store/app.ts:68-72,210-219`) rendered by `Toasts` (`bits.tsx:74-111`).
  `tests/tabs.test.ts` seeds `toasts: []`, and the store is imported in node tests. Moving to a
  toast library would pull a UI package into the store and add a dependency for no visible
  gain → keep the mechanism, restyle only.
- `.menu`, `.menu-item`, `.menu-separator` (`src/index.css` `@layer components`) and the
  `--overlay` / `--shadow` variables are used only by `Menu.tsx`, `Modal.tsx`, `bits.tsx:92`.
- The three `@radix-ui/react-*` packages are imported only in `Modal.tsx` and `Menu.tsx`.

## Requirements
- R1: `dialog.tsx`, `alert-dialog.tsx`, `dropdown-menu.tsx`, `context-menu.tsx` exist in
  `src/components/ui/` (CLI).
- R2: `Modal` keeps its exact props and renders shadcn `Dialog`: header with title and close
  button, scrolling body, optional footer; `width` and `tall` honoured; never larger than
  94 vw × 88 vh.
- R3: `Dropdown` and `WithContextMenu` keep their exact props and `MenuEntry` type; icons,
  `danger`, `disabled` and separators render; focus is not returned to the trigger on close.
- R4: `ConfirmDialog` renders an `AlertDialog`: Escape and Cancel close it; clicking outside
  does not; the confirm button is the destructive variant.
- R5: Toasts keep their behaviour (max 4, 3.5 s / 9 s auto-dismiss, dismiss button,
  `role="status"` / `"alert"`), styled as popover cards with the kind icon coloured.
- R6: Layering: dialog 50, select/menu popups 60, toasts 70, tooltips above menus.
- R7: `Modal.tsx` and `Menu.tsx` no longer import `@radix-ui/react-*` directly, and no
  `menu`, `menu-item` or `menu-separator` class remains in `src/**/*.tsx`.

## Architecture
- `Modal` → `Dialog open onOpenChange` + `DialogContent showCloseButton` with
  `style={{ width, height }}` and `className="max-w-[94vw] max-h-[88vh] p-0 gap-0"`;
  `DialogHeader` / `DialogTitle` / body div / `DialogFooter`.
- `Menu.tsx` `entries()` maps to `DropdownMenuItem` / `ContextMenuItem` with
  `variant={entry.danger ? "destructive" : "default"}`.
- `ConfirmDialog` → `AlertDialog open` + `AlertDialogAction` / `AlertDialogCancel`, still driven
  by `store.dialog`.
- Menu and select content: compact items (26 px rows, 13 px text) set once in the ui files.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/components/ui/{dialog,alert-dialog,dropdown-menu,context-menu}.tsx` | shadcn components | NEW (CLI), sizes edited |
| `src/components/ui/Modal.tsx` | dialog wrapper | modify: body rewritten, props unchanged |
| `src/components/ui/Menu.tsx` | menu wrapper | modify: body rewritten, props unchanged |
| `src/components/dialogs/SaveDialogs.tsx` (`ConfirmDialog`) | delete confirmation | modify |
| `src/components/ui/bits.tsx:74-111` | toasts | modify: classes only |
| `src/components/Sidebar.tsx:119-123` | `MoreButton` open-state styling (`data-[state=open]`) | verify, adjust if the attribute moved |

## Implementation steps
1. `npx shadcn@4.23.1 add dialog alert-dialog dropdown-menu context-menu`.
2. Edit the four files: item height, text size, radius, `z-[60]` on menu content, `z-50` on
   dialog overlay/content.
3. `ui/Modal.tsx`: rewrite on `Dialog*` parts; keep `aria-describedby={undefined}`.
4. Open each of the 7 dialogs in `npm run dev` and compare with the previous layout
   (header, scroll, footer, `tall` in Variables / Collection / Code dialogs).
5. `ui/Menu.tsx`: rewrite `entries()`, `Dropdown`, `WithContextMenu`; keep `onCloseAutoFocus`.
6. `dialogs/SaveDialogs.tsx`: `ConfirmDialog` on `AlertDialog`.
7. `ui/bits.tsx`: toast card on `bg-popover text-popover-foreground border shadow-md`,
   icon colours from `ok` / `destructive` / `muted-foreground`; drop `shadow-[var(--shadow)]`.

## Todo list
- [x] Components added and sized
- [x] `Modal` on shadcn `Dialog`
- [x] `Menu` on shadcn menus
- [x] `ConfirmDialog` on `AlertDialog`
- [x] Toast restyle

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing
- [x] `npm run build` exits 0
- [ ] `grep -rn "@radix-ui/react-" src --include=*.tsx | grep -v "components/ui/[a-z-]*\.tsx"` prints nothing
- [ ] `grep -rnE "className=\"[^\"]*\bmenu(-item|-separator)?\b" src --include=*.tsx` prints nothing
- [ ] `git diff --stat -- src/components/dialogs` shows only `SaveDialogs.tsx` (wrapper APIs held)
- [ ] `npm run dev`: Settings, Import, Variables, Collection, Code, Save As and a Delete
      confirmation each open, scroll when tall, close with Escape and the X; the Delete
      confirmation does not close on an outside click
- [ ] `npm run dev`: right-click a collection, folder, request, environment and a tab → menu
      opens at the pointer; Delete is red; after "Delete" focus is not stuck on a removed row
- [ ] `npm run dev`: the row `…` button stays visible while its menu is open
- [ ] `npm run dev`: a select inside Settings opens above the dialog; a toast shows above both
- [ ] No "Missing `Description`" or other Radix warning in the browser console

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| shadcn `DialogContent` default layout (`grid gap-4 p-6 sm:max-w-lg`) fights `width` / `tall` | high | medium | Override in `Modal` (`p-0 gap-0`, inline width/height, `sm:max-w-[94vw]`) |
| Open/close animations look broken because dialogs unmount at once | medium | low | Keep enter animation only; remove exit classes in `dialog.tsx` |
| Context menu `asChild` trigger on sidebar rows loses drag-and-drop handlers | low | high | Rows keep their own props; verify drag after conversion |
| `data-[state=open]` on `MoreButton` no longer set by the trigger | low | low | Listed in Related files; check and adjust |

## Security considerations
- Dialogs handle secrets (auth fields, proxy URL with credentials, imported files). The rewrite
  changes containers only; no field value is logged, put in an attribute, or moved to a toast.
- Menu labels and toast messages include user-controlled names (collection, request, file
  path): they are rendered as React text nodes, never via `dangerouslySetInnerHTML`.

## Next steps
- Phase 05. After it, phase 06 removes the direct `@radix-ui/react-*` dependencies if the CLI
  components import the unified `radix-ui` package.
