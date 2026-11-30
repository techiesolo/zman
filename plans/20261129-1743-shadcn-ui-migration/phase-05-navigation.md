# Phase 05 — Tabs, sidebar, tab bar, tables

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: phase-01, phase-02, phase-03
- Docs/research: [research-02](research/research-02-ui-inventory.md) §1, §2, §4

## Overview
- Date: 2026-11-29
- Priority: medium
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Bring the navigation chrome onto shadcn components and the new tokens: section
  tabs, sidebar view switcher and tree, request tab bar, top bar, response tables, badges,
  empty states.

## Key insights
- `TabStrip` (`ui/bits.tsx:50-70`) is an underline tab strip with a count/dot badge and a
  right-hand slot, used at `RequestEditor.tsx:229`, `ResponseViewer.tsx:188`,
  `CollectionDialog.tsx:59`. Its callers render the panel themselves from the active value,
  so only the *list* part of shadcn `Tabs` is needed.
- The sidebar view switcher is three pill `role="tab"` buttons (`Sidebar.tsx:41-56`).
- The request tab bar (`TabBar.tsx`) is not a tabs widget in the shadcn sense: tabs close,
  scroll horizontally, carry a dirty dot, a method badge, a context menu and middle-click
  (`TabBar.tsx:40-98`). It stays custom and is re-themed.
- The sidebar tree is custom: `div role="button"` rows, inline indent, native HTML5 drag and
  drop with inset box-shadow drop hints (`Sidebar.tsx:148-162,221-230,299,444-451`). shadcn's
  `Sidebar` component is an app-shell layout, not a tree → not used. Rows are re-themed only.
- `MethodBadge` (`bits.tsx:20-26`) is coloured text, used in the tree, history and tab bar.
  The "Not saved" pill (`RequestEditor.tsx:149`) and tab-strip counts (`bits.tsx:63`) are badges.
- Response headers and cookies are native `<table>`s (`ResponseViewer.tsx:303,323`).
- Empty states are ad-hoc centred text + buttons (`App.tsx:131-144`, `Sidebar.tsx:232-240`,
  `ResponseViewer` idle state).
- `Split` (`ui/Split.tsx`) stores px and fraction sizes in `layout` and already works; only its
  divider colours use old tokens.
- Direct accent uses to convert: `shadow-[inset_…var(--accent)]` (`Sidebar.tsx:157-158`,
  `TabBar.tsx:56`), `text-[var(--var-ok)]` (`Sidebar.tsx:570`).
- Surfaces use the legacy utilities `bg-panel`, `bg-surface`, `bg-hover`, `bg-active`,
  `border-line`, `text-fg-muted`, `text-faint` (phase 01 aliases).

## Requirements
- R1: `tabs.tsx`, `badge.tsx`, `separator.tsx`, `table.tsx`, `empty.tsx`, `kbd.tsx` exist in
  `src/components/ui/` (CLI).
- R2: `TabStrip` keeps its props and renders shadcn `Tabs` + `TabsList variant="line"` +
  `TabsTrigger`, with count/dot badges and the right-hand slot. Arrow keys move between tabs.
- R3: The sidebar view switcher is a shadcn `Tabs` list (segmented style) bound to `sidebarView`.
- R4: Sidebar rows, panel headers, the tab bar and the top bar use only shadcn token utilities
  (`bg-sidebar`, `bg-sidebar-accent`, `text-sidebar-foreground`, `border-sidebar-border`,
  `bg-background`, `text-muted-foreground`, …). Row height 28 px, selected row
  `bg-sidebar-accent`, drop hints in `primary`.
- R5: Drag and drop, inline rename, filtering, expand/collapse, context menus, `aria-current`,
  history grouping and the hover-only action buttons behave as before.
- R6: `MethodBadge` keeps its colours and fixed width; "Not saved" and tab counts are `Badge`.
- R7: Response headers and cookies render with shadcn `Table` parts at 12.5 px mono, selectable.
- R8: The three empty states use `Empty`; the idle response hint shows the shortcut in `Kbd`.
- R9: After this phase no file outside `src/components/ui/` and `src/index.css` uses the legacy
  utilities `surface`, `panel`, `hover`, `active`, `line`, `fg`, `fg-muted`, `faint`, `brand*`.

## Architecture
Token map applied in this phase (legacy utility → shadcn utility):

| Legacy | Main area | Sidebar / top bar / tab bar |
|---|---|---|
| `bg-surface` | `bg-background` | — |
| `bg-panel` | `bg-muted` | `bg-sidebar` |
| `bg-hover` | `bg-accent` | `bg-sidebar-accent/60` |
| `bg-active` | `bg-secondary` | `bg-sidebar-accent` |
| `border-line`, `bg-line` | `border-border`, `bg-border` | `border-sidebar-border` |
| `text-fg` | `text-foreground` | `text-sidebar-foreground` |
| `text-fg-muted` | `text-muted-foreground` | same |
| `text-faint` | `text-muted-foreground/70` | same |
| `*-brand`, `brand-soft` | `*-primary`, `bg-primary/10` | same |
| `text-danger`, `bg-danger-soft` | `text-destructive`, `bg-destructive/10` | same |

`ok`, `warn`, `warn-soft` keep their names (no shadcn equivalent).

## Related code files
| File | Role | Change |
|---|---|---|
| `src/components/ui/{tabs,badge,separator,table,empty,kbd}.tsx` | shadcn components | NEW (CLI), sizes edited |
| `src/components/ui/bits.tsx:20-70` | `MethodBadge`, `TabStrip` | modify |
| `src/components/Sidebar.tsx` | view switcher, panels, tree, environments, history | modify |
| `src/components/TabBar.tsx:15-98` | request tabs | modify: classes |
| `src/App.tsx:83-144,165-185` | top bar, empty state, shell | modify: classes, `Empty` |
| `src/components/RequestEditor.tsx:136-153,171` | breadcrumb, "Not saved", rule | modify |
| `src/components/ResponseViewer.tsx:97,188-340` | banner, tabs, tables, idle state | modify |
| `src/components/ui/Split.tsx:58-64` | divider colours | modify: classes |
| `src/components/{AuthEditor,BodyEditor}.tsx`, `dialogs/*.tsx` | remaining legacy utilities | modify: classes |

## Implementation steps
1. `npx shadcn@4.23.1 add tabs badge separator table empty kbd`; set compact sizes.
2. `ui/bits.tsx`: `TabStrip` on `Tabs` (controlled `value` / `onValueChange`, no `TabsContent`);
   badges on `Badge`; `MethodBadge` keeps inline colour.
3. `Sidebar.tsx`: view switcher on `Tabs`; `PanelHeader`, filter row, separators (`Separator`).
4. `Sidebar.tsx`: collection / item / environment / history rows → token map (sidebar column);
   `DROP_CLASS` shadows from `var(--primary)`; `text-[var(--var-ok)]` stays (app token).
5. `TabBar.tsx`: token map; active indicator `shadow-[inset_0_2px_0_var(--primary)]`.
6. `App.tsx`: top bar and shell → token map; empty workspace → `Empty`.
7. `RequestEditor.tsx`: breadcrumb colours, `Badge` for "Not saved", `Separator` for the rule.
8. `ResponseViewer.tsx`: warning banner on `warn` tokens, `Table` for headers and cookies,
   `Empty` + `Kbd` for the idle state.
9. `ui/Split.tsx`: `bg-border`, `group-hover:bg-primary/40`.
10. Sweep the remaining files (`AuthEditor`, `BodyEditor`, dialogs, `KVTable` stays for
    phase 06) with the token map until the R9 grep is clean.

## Todo list
- [x] Components added and sized
- [x] `TabStrip` and badges
- [x] Sidebar switcher, headers, rows
- [x] Tab bar and top bar
- [x] Request header area and response viewer
- [x] `Split` divider
- [x] Legacy utility sweep

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing
- [x] `npm run build` exits 0
- [ ] `grep -rnE "\b(bg|text|border|ring|shadow|outline|divide)-(surface|panel|hover|active|line|fg|fg-muted|faint|brand(-soft|-hover|-fg)?)\b" src --include=*.tsx | grep -v "components/ui/KVTable.tsx\|components/ui/VarInput.tsx\|components/ui/CodeEditor.tsx"` prints nothing
- [ ] `grep -rn "<table" src --include=*.tsx | grep -v "components/ui/"` prints nothing
- [ ] `npm run dev`: Params / Authorization / Headers / Body switch by click and by arrow keys;
      the Headers count badge updates when a header is added
- [ ] `npm run dev`: Collections / Environments / History switch; the choice survives a reload
- [ ] `npm run dev`: drag a request into a folder, before and after another request → the drop
      hint line/fill shows and the item lands where indicated; rename with double-click, Enter
      commits, Escape cancels; the filter narrows the tree and the clear button restores it
- [ ] `npm run dev`: open six requests → the tab bar scrolls, the active tab has the accent
      line, the dirty dot turns into the close X on hover, middle click closes
- [ ] `npm run dev`: send a request → status line, Headers and Cookies tables are readable and
      their text can be selected, in light and dark
- [ ] Sidebar and response dividers still drag

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `Tabs` roving focus conflicts with the window-level shortcuts or steals arrow keys from inputs | low | medium | Triggers only handle keys when focused; check Ctrl/Cmd+Enter with a tab trigger focused |
| Drop-hint shadows vanish (arbitrary-value class typo) and drag targets become invisible | medium | medium | Explicit drag criterion |
| Sidebar contrast too low with neutral `sidebar` tokens in dark mode | medium | low | Tune `--sidebar` / `--sidebar-accent` in `.dark` |
| Large mechanical class sweep changes a colour meaning by mistake | medium | low | Token map table is the single reference; grep criterion; both-theme pass |
| `Table` default paddings break the dense header list | medium | low | Edit `table.tsx` cell padding to the current values |

## Security considerations
- Response headers, cookies and history URLs are untrusted server/user data shown in this UI:
  they must stay rendered as text. The HTML preview `iframe` (`ResponseViewer.tsx:287`,
  `sandbox=""` plus `PREVIEW_CSP`) is not touched by this phase and must not be.

## Next steps
- Phase 06 converts the three remaining custom widgets and deletes the legacy layer.
