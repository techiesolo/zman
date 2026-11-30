# Research 01 — shadcn/ui on an existing Vite + Tailwind v4 app

Read on 2026-11-29. Sources: ui.shadcn.com/docs/{installation/vite, installation/manual,
tailwind-v4, components-json, theming, dark-mode/vite, cli, react-19, components/resizable,
components}, tailwindcss.com/docs/compatibility, and `npm view` for versions.

## Install on an existing project
- Tailwind is already set up → skip that step (installation/vite).
- `npx shadcn@latest init`. `init -t vite` is for new projects only (cli).
- `init` flags: `-b/--base` (`base` | `radix` | `aria`), `-p/--preset`, `-y/--yes`, `-d/--defaults`,
  `-f/--force`, `-c/--cwd`, `--css-variables` (default true), `-s/--silent` (cli).
- The components page lists Base UI first, then Radix UI, then React Aria. zman already uses
  Radix → `-b radix`.
- `init` "installs dependencies, adds the cn util and configures CSS variables" (cli). The docs
  do not list the exact files written. **Unverified until a real run.**
- Manual install packages: `shadcn class-variance-authority cn lucide-react tw-animate-css`;
  `-D @types/node` for the alias (installation/manual, installation/vite). `cn` 0.5.2 is "drop-in
  replacement for clsx + tailwind-merge" (npm).
- `migrate radix` rewrites `@radix-ui/react-*` imports to the unified `radix-ui` package
  (cli). Whether freshly added components import `radix-ui` or individual packages is
  **not stated; verify on first `add`.**

## Path alias
- tsconfig: `"baseUrl": "."`, `"paths": { "@/*": ["./src/*"] }`.
- vite: `resolve.alias: { "@": path.resolve(__dirname, "./src") }`.
- Aliases "are still required when using the CLI" (components-json). `@` itself is a preference.
- zman has one `tsconfig.json` (no `tsconfig.app.json`): the paths go there.

## components.json
- `$schema`, `style` (fixed at init; examples show `new-york`, `base-nova`), `rsc`, `tsx`,
  `tailwind.config` (**blank for v4**), `tailwind.css`, `tailwind.baseColor`
  (`neutral | stone | zinc | mauve | olive | mist | taupe`, fixed at init),
  `tailwind.cssVariables`, `tailwind.prefix`, `aliases.{components,utils,ui,lib,hooks}`,
  `iconLibrary` (`lucide`), `registries`.

## CSS the theme uses (Tailwind v4)
- Imports: `tailwindcss`, `tw-animate-css`, `shadcn/tailwind.css`.
- `@custom-variant dark (&:is(.dark *));`
- `@theme inline` maps `--color-X: var(--X)` for background, foreground, card, popover, primary,
  secondary, muted, accent (each with `-foreground`), destructive, border, input, ring,
  chart-1..5, sidebar-*; radius scale `--radius-sm … --radius-4xl` from `--radius`.
- `:root` / `.dark` hold the values, all **oklch**. Neutral light: background `oklch(1 0 0)`,
  foreground `oklch(0.145 0 0)`, border `oklch(0.922 0 0)`, `--radius: 0.625rem`.
  Neutral dark: background `oklch(0.145 0 0)`, card `oklch(0.205 0 0)`, border `oklch(1 0 0 / 10%)`.
- Base layer: `* { @apply border-border outline-ring/50; }`, `body { @apply bg-background text-foreground; }`.

## Dark mode
- Tokens are overridden inside `.dark`; the documented provider toggles the class on `<html>`.
- A `data-theme` selector is not covered by the docs.

## React 19
- "All components are updated for Tailwind v4 and React 19. We've removed the forwardRefs."
- npm may raise ERESOLVE for some packages; documented fix is `--legacy-peer-deps` per package.
  `radix-ui` 1.8.1 peer range includes `^19.0` (npm).

## CLI `add`
- `npx shadcn@latest add <component>`; `--dry-run` "preview changes without writing files";
  `--diff [path]`; `--view [path]`; `-o/--overwrite` (default false); `-p/--path`.

## Browser floor
- Tailwind v4 core needs Safari 16.4, Chrome 111, Firefox 128. zman already ships Tailwind v4,
  so this floor is not new. shadcn states no separate floor.

## Components relevant here
Button, Button Group, Input, Input Group, Textarea, Label, Field, Select, Native Select, Checkbox,
Switch, Radio Group, Toggle, Toggle Group, Tooltip, Dialog, Alert Dialog, Dropdown Menu,
Context Menu, Tabs, Badge, Separator, Table, Empty, Kbd, Spinner, Scroll Area, Resizable, Toast.
- Resizable wraps `react-resizable-panels` v4 (new dependency).
- The `components/sonner` URL now serves a Base UI "Toast" page; Sonner is not in the list.

## Versions (npm, 2026-11-29)
shadcn 4.23.1 · radix-ui 1.8.1 · tw-animate-css 1.4.0 · class-variance-authority 0.7.1 ·
cn 0.5.2 · tailwind-merge 3.7.1 · clsx 2.1.1
