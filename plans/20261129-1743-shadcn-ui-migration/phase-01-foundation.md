# Phase 01 — Foundation: alias, init, tokens, dark class

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: none
- Docs/research: [research-01](research/research-01-shadcn-docs.md), [research-02](research/research-02-ui-inventory.md)

## Overview
- Date: 2026-11-29
- Priority: high
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Set up shadcn/ui and the new token set. No component is replaced yet, but the
  whole app recolours because the old variables become aliases of the new ones.

## Key insights
- No `@/` alias, `components.json` or `cn` helper exists (`tsconfig.json`, `vite.config.ts`;
  research-02 "Scaffolding"). The CLI requires aliases (research-01 "Path alias").
- `vitest` reads `vite.config.ts` (`vite.config.ts:3,18-21`), so one `resolve.alias` serves
  build, dev and tests.
- The docs do not say exactly which files `init` writes or which packages components import
  (research-01, two "unverified" notes). `init` also rewrites the CSS entry, and
  `src/index.css` holds rules that must survive (research-02 "CSS a restyle must keep").
  → run `init` on a clean tree, read `git diff`, then merge by hand.
- Old tokens are used in ~every className (`bg-surface`, `text-muted`, `border-line`, …) through
  `@theme inline` (`src/index.css:83-103`). Pointing those variables at the new tokens recolours
  everything without touching a component: expand now, migrate in 02–05, contract in 06.
- Dark mode today is `data-theme` on `<html>` (`src/App.tsx:16-29`, `src/index.css:45`); shadcn
  components use `dark:` built on a `.dark` class (research-01 "Dark mode"). Nothing else reads
  `data-theme` (CodeMirror reads variables only, `CodeEditor.tsx:17-71`).
- shadcn defaults are roomier than this app: `--radius: 0.625rem`, 36 px controls, 14 px text;
  zman is 13 px with 30/26 px controls (`src/index.css:117`, `.btn`, `.btn-sm`).
- App-specific colours have no shadcn equivalent and stay: method colours, syntax colours,
  `var-ok` / `var-missing`, `ok`, `warn`, `warn-soft`, `danger-soft`.
- The app loads nothing from the network (`src/index.css:3-6`, CSP in `src-tauri/tauri.conf.json`).

## Requirements
- R1: `@/x` resolves to `src/x` in `tsc`, `vite build`, `vite dev` and `vitest`.
- R2: `components.json` exists: Radix base, `tsx: true`, `rsc: false`, `tailwind.config: ""`,
  `tailwind.css: "src/index.css"`, `baseColor: "neutral"`, `cssVariables: true`,
  `iconLibrary: "lucide"`, aliases under `@/components`, `@/components/ui`, `@/lib`, `@/hooks`.
- R3: `src/lib/utils.ts` exports `cn`.
- R4: `src/index.css` defines the shadcn tokens for light (`:root`) and dark (`.dark`), the
  `@theme inline` mapping, `@custom-variant dark`, and keeps every rule listed in research-02
  "CSS a restyle must keep".
- R5: Density: `--radius: 0.375rem`; body stays 13 px; `--font-sans` / `--font-mono` stay the
  system stacks. No `@font-face`, no font package, no remote `@import`.
- R6: Accent: `--primary` = today's accent (light `#4f46e5`, dark `#6366f1`), `--ring` derived
  from it; all greys from shadcn "neutral".
- R7: Every old variable still resolves, defined once as an alias of a new token (table below),
  so no component file changes in this phase.
- R8: `useTheme` toggles the `dark` class on `<html>` and sets `color-scheme`; `data-theme` is
  no longer written or selected.
- R9: The versions of `shadcn` and every added package are pinned by `package-lock.json`.

## Architecture
Alias table (old → new), written in `src/index.css` in place of the old literal values:

| Old | New | Old | New |
|---|---|---|---|
| `--surface` | `--background` | `--accent` (old) | `--primary` |
| `--panel` | `--sidebar` | `--accent-hover` | `color-mix(in oklab, var(--primary) 88%, black)` |
| `--hover` | `--accent` (shadcn) | `--accent-soft` | `color-mix(in oklab, var(--primary) 12%, var(--background))` |
| `--active` | `--secondary` | `--accent-fg` | `--primary-foreground` |
| `--line` | `--border` | `--danger` | `--destructive` |
| `--fg` | `--foreground` | `--overlay`, `--shadow` | kept as literals |
| `--muted` (old) | `--muted-foreground` | `--faint` | `color-mix(in oklab, var(--muted-foreground) 65%, var(--background))` |

Name clash: old `--muted` / `--accent` are text and brand colours; shadcn's are backgrounds.
The Tailwind names decide what classNames mean, so in `@theme inline`:
- shadcn names take their standard meaning: `--color-muted`, `--color-accent`, `--color-primary`, …
- old utilities that would collide are kept under **legacy names** for phases 02–05:
  `--color-fg-muted` (old `muted`), `--color-brand` (old `accent`), `--color-brand-soft`,
  `--color-brand-hover`, `--color-brand-fg`. A one-off codemod renames the classNames
  (`text-muted` → `text-fg-muted`, `bg-accent` → `bg-brand`, `accent-soft` → `brand-soft`, …).
- non-colliding old names (`surface`, `panel`, `hover`, `active`, `line`, `fg`, `faint`, `danger`,
  `ok`, `warn`, `*-soft`) stay mapped as they are.

Dark switch: `root.classList.toggle("dark", dark)`; `:root { color-scheme: light }`,
`.dark { color-scheme: dark }`.

## Related code files
| File | Role | Change |
|---|---|---|
| `tsconfig.json` | compiler options | modify: `baseUrl`, `paths` |
| `vite.config.ts` | build + test config | modify: `resolve.alias` |
| `components.json` | shadcn config | NEW (by CLI) |
| `src/lib/utils.ts` | `cn` | NEW (by CLI) |
| `package.json`, `package-lock.json` | dependencies | modify (by CLI) |
| `src/index.css:1-131` | tokens, theme map, base rules | modify: merge |
| `src/App.tsx:16-29` | `useTheme` | modify: class instead of `data-theme` |
| `src/**/*.tsx` | classNames using old `muted` / `accent*` utilities | modify: codemod rename only |
| `tests/ui.test.ts` | — | add `cn` alias smoke test |

## Implementation steps
1. Confirm `git status` is clean (see plan.md "Preconditions").
2. `tsconfig.json`: add `"baseUrl": "."` and `"paths": { "@/*": ["./src/*"] }`.
3. `vite.config.ts`: add `resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } }`
   (the package is `"type": "module"`, so no `__dirname`).
4. Run `npx shadcn@4.23.1 init -b radix` choosing base colour `neutral`, CSS variables on.
   Read `git status` and `git diff` in full. Record in this file's Key insights: files written,
   packages added, and whether a font package or remote import was added.
5. If `init` added a font package or a font `@import`, remove both (R5).
6. `src/index.css`: merge by hand — keep the CLI's imports, `@custom-variant dark`,
   `@theme inline` and token blocks; restore every rule from research-02 "CSS a restyle must
   keep"; keep the existing `@layer components` block untouched (it is removed in phase 06).
7. `src/index.css`: set `--radius: 0.375rem`; set `--primary`, `--primary-foreground`, `--ring`
   per R6 in both themes (convert the hex values to oklch).
8. `src/index.css`: replace the old literal variables with the alias table; keep m-*, syn-*,
   var-*, ok, warn, warn-soft, danger-soft, overlay, shadow as literals in `:root` and `.dark`.
9. `src/index.css` `@theme inline`: add the legacy names, drop the old `--color-muted` /
   `--color-accent*` mappings in favour of shadcn's.
10. Codemod over `src/**/*.tsx` and the `@layer components` CSS: rename the colliding utilities
    (`*-muted` → `*-fg-muted`, `*-accent` → `*-brand`, `accent-soft|hover|fg` → `brand-*`),
    including `/40`-style opacity suffixes and `var(--accent)` / `var(--muted)` in arbitrary values.
11. `src/App.tsx:16-29`: toggle the `dark` class; remove `dataset.theme`.
12. `tests/ui.test.ts`: import `cn` through `@/lib/utils`; assert `cn("p-2", false, "p-4")` is `"p-4"`.
13. Add a base rule so shadcn's 14 px `text-sm` defaults do not creep in: record the size scale
    to use in components — 13 px default, 12 px small, 11 px micro — as `--text-*` theme
    variables for later phases.

## Todo list
- [x] Alias in `tsconfig.json` and `vite.config.ts`
- [x] `shadcn init`, diff recorded, fonts removed if added
- [x] `src/index.css` merged: tokens, radius, accent, aliases, legacy names
- [x] ClassName codemod for colliding utilities
- [x] `useTheme` on the `dark` class
- [x] `cn` smoke test

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing, 106 passing (105 + the `cn` test)
- [x] `npm run build` exits 0
- [x] `test -f components.json && test -f src/lib/utils.ts; echo $?` prints `0`
- [ ] `grep -rn "data-theme\|dataset.theme" src index.html` prints nothing
- [ ] `grep -rnE "@font-face|fonts\.googleapis|@fontsource|url\(https?:" src package.json` prints nothing
- [ ] `grep -rnE "\b(text|bg|border|ring|outline|decoration)-(muted|accent)\b" src --include=*.tsx`
      prints only lines inside `src/components/ui/` files created by the CLI (none yet → nothing)
- [x] `git diff --stat -- src-tauri` prints nothing
- [ ] `npm run dev`: the app renders in neutral greys with the indigo Send button; Settings →
      Theme → Dark / Light / Match system each switch at once; `{{var}}` colouring, method
      colours and the JSON editor colours are unchanged
- [ ] `npm run dev`: no request to any host other than `localhost` in the Network panel on load

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `init` overwrites `src/index.css` and drops required rules | high | medium | Clean tree first; hand merge against `git diff`; R4 checklist from research-02 |
| CLI behaviour differs from the docs (base, style names, prompts) | medium | low | Step 4 records what happened; `components.json` is edited to match R2 afterwards |
| Utility rename misses a class and a colour silently changes meaning (`text-muted` becomes a background grey) | medium | medium | Grep criterion above; visual pass in both themes |
| npm ERESOLVE with React 19 | low | low | Documented per-package `--legacy-peer-deps`; note it if used |
| `oklch` / `color-mix` on the webviews | low | medium | Tailwind v4 (already shipped) needs Safari 16.4, which has both |
| Neutral dark borders (`oklch(1 0 0 / 10%)`) too faint for dense tables | medium | low | Tune `--border` in `.dark` during the visual pass |

## Security considerations
- `npx shadcn` runs third-party code at development time: pin the version (4.23.1), use only the
  default registry, and read the full diff before committing. No `registries` entry is added.
- New runtime packages are bundled into `dist/`; the CSP (`script-src 'self'`) is unchanged and
  must stay unchanged. No remote fonts, styles or scripts (R5, grep criterion).

## Next steps
- Phase 02 uses the alias, `cn`, the tokens and the size scale from this phase.
