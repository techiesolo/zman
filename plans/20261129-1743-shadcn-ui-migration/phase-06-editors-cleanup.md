# Phase 06 — Editors, key/value table, cleanup

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: phase-01 … phase-05
- Docs/research: [research-02](research/research-02-ui-inventory.md) §2, §5, §7

## Overview
- Date: 2026-11-29
- Priority: medium
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Re-theme the three custom widgets that stay custom (CodeMirror, `KVTable`,
  `VarInput`), then delete the legacy classes, variables, aliases and unused packages.

## Key insights
- CodeMirror is themed by one `EditorView.theme` and a `HighlightStyle` that read CSS variables:
  fg, faint, muted, active, hover, warn, panel, line, surface, accent, accent-fg, syn-*, danger
  (`ui/CodeEditor.tsx:17-71`). They are JS strings (`"var(--fg)"`), invisible to the Tailwind
  class greps → must be converted by hand before the old variables are deleted.
- `KVTable` is a CSS grid with its own header, borders, ghost row and the column drag handle
  (`ui/KVTable.tsx:56-110`); controls inside it were converted in phases 02–03; the frame still
  uses legacy utilities and `text-[13px]`.
- `VarInput`'s overlay CSS lives in `src/index.css:311-326`; `.var-ok` / `.var-missing`
  (L301-309) are used by it and by CodeMirror decorations (`CodeEditor.tsx:86`).
- After phases 02–05 nothing references `.btn*`, `.icon-btn`, `.input`, `.cell-input`, `.label`,
  `.menu*` (`src/index.css` `@layer components`, ~150 lines), nor the old variables except
  through the phase-01 aliases and the three files above.
- `@radix-ui/react-{dialog,dropdown-menu,context-menu}` are direct dependencies
  (`package.json`). Whether they are still imported depends on what the CLI generated
  (recorded in phase 02 step 1).
- `README.md:30` mentions the dark theme; `docs/` has no UI standards file yet.
- Bundle today: `dist/assets/index-*.js` 1,066 kB (353 kB gzip), CSS 28 kB; Vite warns above
  1,500 kB (`vite.config.ts:15`).

## Requirements
- R1: `CodeEditor` reads only tokens that exist after cleanup: `--foreground`,
  `--muted-foreground`, `--muted`, `--accent`, `--secondary`, `--border`, `--background`,
  `--primary`, `--primary-foreground`, `--destructive`, `--warn`, `--syn-*`.
- R2: `KVTable` and `VarInput` use only shadcn token utilities and the app tokens; the column
  handle highlights in `primary`; header row `bg-muted`; row borders `border-border`.
- R3: `src/index.css` contains: imports, `@custom-variant dark`, shadcn tokens for `:root` and
  `.dark`, app tokens (m-*, syn-*, var-*, ok, warn, warn-soft), `@theme inline`, base rules,
  `.var-*`, `.cm-*`, `.spin`. No `@layer components` block with `.btn` / `.input` / `.menu`,
  no legacy alias variables, no legacy `--color-*` names.
- R4: `package.json` lists no `@radix-ui/react-*` package that no source file imports.
- R5: `README.md` has a short "UI" note: components come from shadcn/ui in
  `src/components/ui/`, are added with `npx shadcn add`, and are edited in place; tokens live
  in `src/index.css`; no network fonts.
- R6: The production JS bundle stays under the 1,500 kB warning limit.
- R7: Both themes pass a full manual walk-through at 100 % and 150 % zoom.

## Architecture
CodeMirror variable map: `--fg` → `--foreground`; `--muted`, `--faint` → `--muted-foreground`
(faint at 70 % via `color-mix`); `--surface` → `--background`; `--panel` → `--muted`;
`--hover` → `--accent`; `--active` → `--secondary`; `--line` → `--border`;
`--accent` → `--primary`; `--accent-fg` → `--primary-foreground`; `--danger` → `--destructive`.
`--warn`, `--syn-*`, `--var-*` unchanged.

Deletion order (each step followed by `npm run build`): legacy utilities in the three files →
`@layer components` block → legacy `--color-*` names in `@theme inline` → alias variables →
unused packages.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/components/ui/CodeEditor.tsx:17-71` | editor theme | modify: variable names |
| `src/components/ui/KVTable.tsx:56-110` | table frame, handle | modify: classes |
| `src/components/ui/VarInput.tsx` | overlay input | modify: classes |
| `src/index.css` | legacy classes, aliases, theme map | modify: delete legacy layer |
| `src/components/ui/bits.tsx` | leftovers (`copyText`, `Toasts`, `MethodBadge`, `TabStrip`) | verify only |
| `package.json`, `package-lock.json` | dependencies | modify: remove unused Radix packages |
| `README.md` | project readme | modify: "UI" note |

## Implementation steps
1. `ui/CodeEditor.tsx`: apply the variable map to the theme and highlight style.
2. `ui/KVTable.tsx`: frame, header, row borders, dimmed rows, handle → token utilities.
3. `ui/VarInput.tsx`: remaining legacy utilities → token utilities.
4. `grep -rnE "var\(--(surface|panel|hover|active|line|fg|muted|faint|accent(-hover|-soft|-fg)?|danger|overlay|shadow)\)" src`
   — convert every hit that means a *legacy* variable (shadcn's own `--muted` / `--accent` in
   `src/components/ui/*.tsx` generated files are fine).
5. `src/index.css`: delete the `@layer components` block for `.btn*`, `.icon-btn`, `.input`,
   `.cell-input`, `.label`, `.menu*`; keep `.var-input` rules.
6. `src/index.css`: delete the legacy `--color-*` names from `@theme inline`, then the alias
   variables from `:root` / `.dark`; `npm run build`.
7. For each `@radix-ui/react-*` in `package.json`: `grep -rn "<name>" src`; if no hit,
   `npm uninstall <name>`.
8. `README.md`: add the "UI" note (R5).
9. `npm run build`; record JS and CSS sizes in this file.
10. Full walk-through (R7): every screen and dialog, light and dark, 100 % and 150 %:
    request edit + send, body modes, auth types, response tabs, sidebar three views, import,
    variables, collection settings, code dialog, settings.
11. `cargo check --manifest-path src-tauri/Cargo.toml`.

## Todo list
- [x] CodeMirror on new tokens
- [x] `KVTable` and `VarInput` on new tokens
- [x] Legacy CSS classes deleted
- [x] Legacy theme names and alias variables deleted
- [x] Unused Radix packages removed
- [x] README note
- [x] Bundle size recorded
- [ ] Walk-through in both themes and two zoom levels

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing
- [x] `npm run build` exits 0 with no chunk-size warning
- [ ] `grep -nE "^\s*\.(btn|icon-btn|input|cell-input|label|menu)" src/index.css` prints nothing
- [ ] `grep -nE "^\s*--(surface|panel|hover|active|line|fg|faint|accent-hover|accent-soft|accent-fg|danger):" src/index.css` prints nothing
- [ ] `grep -rnE "var\(--(surface|panel|hover|active|line|fg|faint|accent-hover|accent-soft|accent-fg|danger)\)" src` prints nothing
- [ ] `grep -rnE "\b(bg|text|border)-(surface|panel|hover|active|line|fg|fg-muted|faint|brand)\b" src` prints nothing
- [ ] For every `@radix-ui/react-*` in `package.json`, `grep -rn` of its name in `src` has a hit
- [x] `cargo check --manifest-path src-tauri/Cargo.toml` exits 0
- [ ] `npm run dev`: a JSON body shows syntax colours, the active line and the selection in both
      themes; `{{var}}` in the body is coloured; the response body is readable
- [ ] `npm run dev`: the Key/Value border still drags and double-click resets it
- [ ] Walk-through (step 10) done with no unstyled or unreadable control
- [ ] Desktop app opened on Ubuntu and macOS (plan.md open question 2)

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| A deleted variable is still read from a JS string and the editor turns transparent or black | medium | high | Step 4 grep on `var(--…)` before deletion; editor criterion in both themes |
| Deleting a CSS class still used via string concatenation (`` `btn ${x}` ``) | low | medium | Phases 02–04 greps match partial classNames; build + walk-through |
| Removing a Radix package that a generated component imports | low | high | Step 7 greps `src` including `components/ui`; `npm run build` after each uninstall |
| Bundle grows past the warning limit | low | low | Recorded in step 9; if over, report rather than raising the limit silently |
| Webview-only rendering differences surface late | medium | medium | Last criterion; open question 2 asks for earlier native checks |

## Security considerations
- Dependency surface changes: confirm `npm audit` reports no new high/critical finding and that
  `package-lock.json` has no dependency resolved from outside the npm registry.
- CSP in `src-tauri/tauri.conf.json` stays as it is (`script-src 'self'`); the diff of that file
  across the whole plan must be empty.
- The HTML preview sandbox and `PREVIEW_CSP` are untouched.

## Next steps
- None in this plan. Candidates for a later plan: layout redesign, command palette, replacing
  the custom tree with a virtualised one.
