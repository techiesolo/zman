# Research 02 — UI inventory of `src/`

Taken on 2026-11-29 against the working tree that includes the (uncommitted) zoom / column
resize / auto-save changes. Line numbers refer to that tree.

## Totals
| Element | Count | Where |
|---|---|---|
| `.btn` family buttons | ~40 | every screen; variants `btn-primary` 8, `btn-sm` 15, `btn-ghost` 2, `btn-danger` 1 |
| `.icon-btn` | ~20 | Sidebar 8, ResponseViewer 3, TabBar 2, KVTable 2, BodyEditor 2, App 2, bits 1, Modal 1 |
| `.input` text inputs | 9 + 5 `VarInput className="input"` | dialogs, Sidebar:89,202, AuthEditor:91-117 |
| `.cell-input` | 2 (+ `VarInput` default) | RequestEditor:40, KVTable:139 |
| native `<select>` | 13 | App:95, AuthEditor:62,120, BodyEditor:61, RequestEditor:157, SaveDialogs:64,89, SettingsDialog:73,146, KVTable:149 … |
| `<textarea>` | 2 | CollectionDialog:104, ImportDialog:148 |
| checkbox | 1 | KVTable:121 |
| radio group | 2 | BodyEditor:45-48 (native), ResponseViewer:225-238 (`role="radio"` segmented) |
| custom switch | 2 | SettingsDialog:23 `Toggle`, Sidebar:617 |
| tab strips | 3 | `TabStrip` bits:50, Sidebar:41, TabBar:17 |
| `title=` tooltips | ~30 | Sidebar 10, ResponseViewer 6, TabBar 3, RequestEditor 3 … |
| `Modal` | 7 | all dialogs |
| `Dropdown` | 2 | RequestEditor:211, Sidebar:119 (`MoreButton`, 4 call sites) |
| `WithContextMenu` | 5 | Sidebar:298,443,552,609, TabBar:48 |
| `.label` | 10 | dialogs, AuthEditor:39, RequestEditor:254 |
| native `<table>` | 2 | ResponseViewer:303,323 |

## Shared helpers (`src/components/ui/`)
- `bits.tsx`: `methodColor`, `MethodBadge` (Sidebar:487,715, TabBar:72), `TabStrip`
  (RequestEditor:229, ResponseViewer:188, CollectionDialog:59), `Toasts` (App:182), `copyText`.
- `Split.tsx`: pointer-capture divider, sizes in px or fraction, persisted in `layout` (App:150,171).
- `VarInput.tsx`: transparent input over a coloured backdrop for `{{vars}}`; class from caller.
- `CodeEditor.tsx`: one `EditorView.theme` + `HighlightStyle` reading CSS variables
  (fg, faint, muted, active, hover, warn, panel, line, surface, accent, accent-fg, syn-*, danger).
- `KVTable.tsx`: CSS grid `role="table"`, ghost row, draggable column divider (`layout.kvKey`).
- `Modal.tsx`: Radix Dialog wrapper, props `title, onClose, width, tall, footer`.
- `Menu.tsx`: `MenuEntry[]` rendered as Radix dropdown or context menu.

## Toasts
- Store-driven: `Toast {id, kind, message}`, `toast()`, `dismissToast()`, max 4
  (`store/app.ts:68-72,210-219`). Rendered by `Toasts` (bits:74-111): auto-dismiss 3.5 s / 9 s
  for errors, `fixed right-3 bottom-3 z-[70]`.

## Sidebar (`Sidebar.tsx`)
- View switcher: 3 pill `role="tab"` buttons (L41-56). `PanelHeader` (L66).
- Filter box `.input h-7 pl-7` with icon and clear button (L199-220).
- Rows: `div role="button" h-7`, indent by inline `paddingLeft: 6 + depth*14` (L451); context menu
  plus hover-only `MoreButton`.
- Drag and drop: native HTML5 DnD (`draggable`, L221-230), module-level `dragged` (L148), drop
  hints via inset box-shadow using `var(--accent)` (L156-158).
- Inline rename `.input h-6` (L79-105). Environment rows with a round `role="switch"` (L586-619).
  History rows grouped by day (L645-724).

## Theming today (`src/index.css`)
- `:root` and `:root[data-theme="dark"]` define 34 variables: surface, panel, hover, active, line,
  fg, muted, faint, accent, accent-hover, accent-soft, accent-fg, danger, ok, warn, warn-soft,
  danger-soft, overlay, shadow, m-get/post/put/patch/delete/other, syn-key/string/number/keyword/
  comment, var-ok, var-missing.
- `@theme inline` maps 17 of them to `--color-*` (L83-103).
- `useTheme` sets `document.documentElement.dataset.theme` (App.tsx:16-29).
- Direct `var(--…)` in TSX: BodyEditor:51, KVTable:123 (`accent-[var(--accent)]`); Sidebar:157-158,
  TabBar:56 (inset shadows); Sidebar:570; bits:6-16,92; Modal:20,23.

## Sizes
- body 13 px; `.btn` 30 px high, `.btn-sm` 26 px / 12 px; `text-xs` ×49, `text-[11px]` ×7,
  `text-[12.5px]` ×4, `text-[13px]` ×3, `text-sm` ×3; ad-hoc overrides `icon-btn h-6 w-6`,
  `h-5 w-5`, `input h-7`, `h-6`.

## CSS a restyle must keep
- `html, body, #root { height: 100% }`; body `overflow: hidden`, `user-select: none`,
  `cursor: default`; `input, textarea, .selectable, .cm-editor { user-select: text }` (L105-131).
- `* { scrollbar-width: thin }` (L139); global `:focus-visible` outline (L144).
- `.var-ok`, `.var-missing`, `.var-input`, `.var-backdrop`, `input.var-highlighted` (L301-326).
- `.cm-editor`, `.cm-scroller` (L328-335); `@keyframes spin` / `.spin` (L337-344).

## Scaffolding
- No `@/` alias (`tsconfig.json`, `vite.config.ts`), no `components.json`, no `src/lib/utils.ts`,
  no clsx / cva / tailwind-merge. `src/lib/` holds domain code only.
- Dependencies in place: `lucide-react`, `@radix-ui/react-{dialog,dropdown-menu,context-menu}`,
  Tailwind 4.3 via `@tailwindcss/vite`.
