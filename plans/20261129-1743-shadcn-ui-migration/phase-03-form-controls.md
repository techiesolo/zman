# Phase 03 — Form controls

## Context links
- Parent plan: [plan.md](plan.md)
- Depends on: phase-01, phase-02
- Docs/research: [research-02](research/research-02-ui-inventory.md) §1, §2

## Overview
- Date: 2026-11-29
- Priority: high
- Implementation status: done
- Review status: reviewed; post-review fixes unreviewed
- Description: Replace `.input` fields, textareas, native selects, the checkbox, radio groups,
  custom switches and `.label` with shadcn components.

## Key insights
- 9 `.input` text inputs, 5 `VarInput className="input"` (`AuthEditor.tsx:91-117`), 2 textareas,
  13 native selects, 1 checkbox (`KVTable.tsx:121`), 1 native radio group
  (`BodyEditor.tsx:45-48`), 1 `role="radio"` segmented control (`ResponseViewer.tsx:225-238`),
  2 hand-made switches (`SettingsDialog.tsx:23`, `Sidebar.tsx:617`), 10 `.label`.
- `VarInput` takes its input class from the caller and defaults to `cell-input`
  (`VarInput.tsx:71`); its overlay CSS (`.var-input`, `.var-backdrop`,
  `src/index.css:311-326`) depends on input and backdrop having identical padding, font and
  line height. It cannot be swapped for shadcn `Input`; it must *share its classes*.
- `.cell-input` (borderless, fills a grid cell) has no shadcn equivalent: it stays a variant.
- The method select is an unstyled `<select>` inside an `.input` wrapper, coloured per method
  (`RequestEditor.tsx:157-166`) → `Select` with coloured items, or `InputGroup`.
- Selects inside Radix dialogs: shadcn `Select` portals its popup; `Modal` content is `z-50`
  (`Modal.tsx:22`) and toasts `z-[70]` — the popup must sit above the dialog.
- The app sets `user-select: none` on body and re-enables it for `input, textarea`
  (`src/index.css:111-131`): shadcn inputs are real `<input>`s, so selection keeps working.
- The global `:focus-visible` outline (`src/index.css:144`) doubles up with shadcn's ring on
  components → scope the global rule to elements without `data-slot`.
- Keyboard shortcuts are window-level `keydown` (`App.tsx` `useShortcuts`); Radix `Select`
  handles its own keys and does not need the native picker.

## Requirements
- R1: `input.tsx`, `textarea.tsx`, `label.tsx`, `select.tsx`, `checkbox.tsx`, `switch.tsx`,
  `radio-group.tsx`, `toggle-group.tsx`, `field.tsx` exist in `src/components/ui/` (CLI).
- R2: Sizes: inputs and select triggers 28 px high (24 px `sm`), 13 px text, radius from `--radius`.
- R3: `inputVariants` is exported from `input.tsx` with variants `field` (bordered) and `cell`
  (borderless grid cell); `VarInput` uses it for both input and backdrop.
- R4: All 13 native selects are shadcn `Select` with the same options, values and `aria-label`;
  the active value is shown in the trigger; the method select keeps per-method colours.
- R5: The KV checkbox is `Checkbox`; body mode is `RadioGroup`; Pretty/Raw/Preview is
  `ToggleGroup type="single"` that cannot be emptied; both switches are `Switch`.
- R6: `.label` usages are `Label` (bound with `htmlFor` where the control has an id) or
  `Field` / `FieldLabel` in dialogs.
- R7: No `input`, `cell-input` or `label` *class* remains in `src/**/*.tsx`; no native `<select>`,
  `type="checkbox"` or `type="radio"` remains outside `src/components/ui/`.
- R8: Behaviour kept: timeout text filter (`SettingsDialog.tsx:108`), rename select-all / Enter /
  Escape (`Sidebar.tsx:79-105`), ghost-row focus retention in `KVTable`, `{{var}}` colouring.
- R9: Exactly one focus indicator is visible on a focused control.

## Architecture
- `Select` popup: `position="popper"`, `z-[60]` (above dialogs, below toasts).
- `VarInput`: `className={cn(inputVariants({ variant }), className)}` on the input and the same
  box classes on `.var-backdrop`; prop `variant: "field" | "cell"` replaces `className="input"`.
- Segmented control: `ToggleGroup` `onValueChange={(v) => v && setView(v)}`.
- Global focus rule becomes `:where(:not([data-slot])):focus-visible { … }`.

## Related code files
| File | Role | Change |
|---|---|---|
| `src/components/ui/{input,textarea,label,select,checkbox,switch,radio-group,toggle-group,field}.tsx` | shadcn components | NEW (CLI), sizes edited |
| `src/components/ui/VarInput.tsx:60-75` | variable input | modify: `variant`, shared classes |
| `src/components/ui/KVTable.tsx:121-150` | checkbox, key input, part-type select | modify |
| `src/components/AuthEditor.tsx:39-120` | fields, selects | modify |
| `src/components/BodyEditor.tsx:45-62` | mode radios, language select | modify |
| `src/components/RequestEditor.tsx:40,157-172,254` | name, method, URL, label | modify |
| `src/components/ResponseViewer.tsx:225-238` | view switch | modify |
| `src/components/Sidebar.tsx:89,202,617` | rename, filter, env switch | modify |
| `src/App.tsx:95` | environment select | modify |
| `src/components/dialogs/{SaveDialogs,SettingsDialog,CollectionDialog,ImportDialog,VariablesDialog}.tsx` | forms | modify |
| `src/index.css:144,311-326` | focus rule, var-input overlay | modify |

## Implementation steps
1. `npx shadcn@4.23.1 add input textarea label select checkbox switch radio-group toggle-group field`.
2. `input.tsx`: extract `inputVariants` (cva) with `field` / `cell`; set sizes per R2. Same sizes
   in `select.tsx` trigger and `textarea.tsx`.
3. `src/index.css`: scope the global focus rule (R9); make `.var-backdrop` inherit the box from
   the shared classes instead of repeating paddings.
4. `ui/VarInput.tsx`: add `variant`; update its 7 call sites (`AuthEditor` ×5 `field`,
   `RequestEditor.tsx:172`, `KVTable` ×2 `cell`).
5. `ui/KVTable.tsx`: `Checkbox`, cell `Input`, part-type `Select` (`size="sm"`, borderless trigger).
6. `SettingsDialog.tsx`: delete the local `Toggle`; use `Switch`, `Select`, `Input`.
7. `SaveDialogs.tsx`, `CollectionDialog.tsx`, `ImportDialog.tsx`, `VariablesDialog.tsx`:
   `Field` + `Label` + `Input` / `Textarea` / `Select`.
8. `AuthEditor.tsx`: local `Field` (L39) → shadcn `Field`; selects → `Select`.
9. `BodyEditor.tsx`: `RadioGroup` for the 6 modes; `Select` for raw language.
10. `RequestEditor.tsx`: method `Select` with coloured items via `methodColor`; name input
    `variant="cell"`; `Label` at L254.
11. `ResponseViewer.tsx`: `ToggleGroup` for Pretty/Raw/Preview.
12. `Sidebar.tsx`: rename and filter → `Input size="sm"`; environment switch → `Switch`.
13. `App.tsx:95`: environment `Select` with a "No environment" item (Radix forbids an empty
    string value → use a sentinel and map it to `null`).

## Todo list
- [x] Components added and sized; `inputVariants`
- [x] `VarInput` on shared variants
- [x] KV table controls
- [x] Dialog forms
- [x] Request / body / auth / response controls
- [x] Sidebar and top-bar controls
- [x] Focus rule scoped

## Success criteria
- [x] `npm run typecheck` exits 0
- [x] `npm test` exits 0, 0 failing
- [x] `npm run build` exits 0
- [ ] `grep -rnE "<select|type=\"(checkbox|radio)\"|role=\"switch\"" src --include=*.tsx | grep -v "components/ui/"` prints nothing
- [ ] `grep -rnE "className=\"[^\"]*\b(input|cell-input|label)\b" src --include=*.tsx` prints nothing
- [ ] `npm run dev`: type `{{base}}/users` in the URL → variable is coloured and the caret sits
      exactly on the text (no offset between text and highlight) at 100 % and 150 % zoom
- [ ] `npm run dev`: typing in the empty last Params row keeps focus while a new empty row appears
- [ ] `npm run dev`: every select opens, shows its current value, changes it, and works with
      arrow keys + Enter; selects inside Settings and Save As open above the dialog
- [ ] `npm run dev`: environment select "No environment" clears the active environment
- [ ] `npm run dev`: Tab through the Save As dialog → one focus ring at a time, in both themes
- [ ] Text in inputs can be selected with the mouse; labels and buttons cannot

## Risk assessment
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `VarInput` text and highlight drift apart (padding / line-height mismatch) | high | high | One shared class source (R3); explicit zoom check in criteria |
| Radix `Select` rejects `value=""` (environment, folder "root") | high | medium | Sentinel values mapped at the call site (step 13; `SaveDialogs.tsx:64,89`) |
| Select popup hidden behind a dialog or clipped by `overflow-hidden` panes | medium | medium | Portal + `z-[60]`; check in Settings, Save As, KV table |
| 13 Radix selects feel slower than native in the KV table (one per row) | low | low | Open question 3 in plan.md; `Native Select` component is the fallback for that one |
| Ghost-row focus lost because the input element type changes | medium | high | Keep the same React key and element kind across ghost → real row (`KVTable.tsx` comment L27-31) |

## Security considerations
- Inputs carry URLs, headers, tokens and passwords (`AuthEditor`). Keep `type="password"`,
  `autoComplete="off"`, `spellCheck={false}`, `autoCapitalize`/`autoCorrect` off exactly where
  they are today; the swap must not turn a masked field into a text field.
- No value is rendered as HTML; `Select` items render option labels as text.

## Next steps
- Phase 04 restyles the dialogs these forms live in.
