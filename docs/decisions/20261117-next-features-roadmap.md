# Roadmap after 1.0: local values, captures, OAuth 2.0 client credentials, runner

- Date: 2026-11-17
- Status: decided — capture rules (1.2) and runner (1.4) superseded by `20261202-pm-scripts.md`

## Problem

- One user, two machines (Ubuntu and macOS). No team, no public release planned.
- Real needs behind the four requested features (scripts, OAuth 2.0, runner, git sharing):
  - Run a multi-step flow (log in → create → read → delete) where a later request uses a value
    from an earlier response, without copying values by hand.
  - Get tokens for APIs that use the OAuth 2.0 client credentials grant without pasting them.
  - Have the same collections and environments on both machines, with history, using git.
- Constraints:
  - Rust cannot be compiled on the development machine; GitHub Actions is the only compiler.
    Work that stays in TypeScript can be tested locally, Rust work cannot.
  - The webview CSP is `script-src 'self'`: no `eval`, no `new Function`.
  - A variable has one value, stored in the environment or collection file. Anything written to
    a variable ends up in a file that would be committed.
  - The desktop app has been run on Ubuntu only. Nobody has opened the macOS build.
- Effort figures below are rough guesses.

## Options considered

### Getting values out of a response

#### Option A — Capture rules (chosen)
- A table on each request: variable ← JSON path / header / status. No code.
- Pros: about 3–4 days; TypeScript only; no JS engine; CSP unchanged; quicker to fill in than
  writing a script.
- Cons: imported Postman scripts still do not run and must be re-entered as rules; rules are a
  zman-only concept.
- Risk: low. Can coexist with a script engine later.

#### Option B — Run a subset of `pm.*` in QuickJS (WASM)
- Pros: imported scripts run unchanged when they stay inside the subset; no new concept.
- Cons: about 1–1.5 weeks; CSP needs `'wasm-unsafe-eval'`; the subset will be asked to grow
  (`pm.expect`, `pm.sendRequest`, crypto-js).
- Risk: WASM under that CSP is unverified on WebKitGTK and WKWebView.

#### Option C — Both
- Two mechanisms for one job, and the cost of both. Rejected for now.

### Same data on two machines

#### Option A — Local values, git managed by the user (chosen)
- The user runs `git init` in the app data folder and uses the git CLI.
- The app adds a per-machine "current value" for variables and a reload-from-disk action.
- Pros: about 3–4 days; no Rust change; tokens never reach a committed file.
- Cons: the repository must live at the app data path on each machine; the user handles merges.

#### Option B — No app change, documentation only
- Works today: files are already pretty-printed JSON, one per collection and environment.
- Cons: tokens in environments get committed; the app must be closed before a pull.

#### Option C — Configurable data folder
- Option A plus a setting pointing the data at any folder.
- Cons: about 3–4 more days and a Rust change that only CI can compile. Not needed yet.

#### Option D — Commit / pull / push inside the app
- Three weeks or more (credentials, merge conflicts, status) for what the git CLI already does.
  Rejected.

### OAuth 2.0 client credentials

#### Option A — A dedicated authorization type (chosen)
- Token URL, client id, secret, scope; the app fetches, caches until expiry and refetches.
- Pros: about 2–3 days; no Rust change (the token request goes through the existing
  `http_send`); Postman `oauth2` configs with `client_credentials` import directly.
- Cons: one more auth type to maintain.

#### Option B — A "Get token" request plus a capture rule
- Free once captures exist. The user must resend it by hand whenever the token expires.

## Decision

Five releases, in this order:

1. **1.0.x — macOS check.** Install the `.dmg` from the `v1.0.0` run on the Mac and fix what
   breaks. It is a precondition for syncing to that machine.
2. **1.1 — Local values and git sync.** Goes first so that tokens written by captures and OAuth
   never land in a committed file.
3. **1.2 — Capture rules.**
4. **1.3 — OAuth 2.0 client credentials.**
5. **1.4 — Runner.** Last, because running a chain needs captures.

Why these won: each is the cheapest option that meets the stated need, all four stay in
TypeScript, and none closes the door on the larger option later.

Explicitly not planned: a `pm.*` script engine, `pm.test` assertions, other OAuth 2.0 grants
(authorization code, password), data-file runs, a CLI runner, built-in git, a configurable data
folder, WebSocket, gRPC.

## Implementation considerations

### 1.1 — Local values and git sync
- Each variable (globals, collection, environment) gets an optional current value kept in a new
  app document, `local.json`, keyed by scope id and variable id. Resolution uses the current
  value when set, otherwise the shared value.
- `local.json`, `state.json` and `history.json` are per machine. README gets a section with the
  `git init` steps and the `.gitignore` to create (`state.json`, `history.json`, `local.json`,
  `*-broken-*.json`).
- "Reload from disk" action: flush pending writes, then rerun `loadAll`. Decide in planning
  whether it also runs on window focus.
- Add a migration path: `state.json` already has `version: 1`; collection and environment files
  have none.

### 1.2 — Capture rules
- On `RequestDef`: `captures: { id, enabled, variable, source: body | header | status, path,
  scope: environment | collection | globals }[]`. Saved in the collection file, so it syncs.
- Path syntax: dot and bracket access (`data.items[0].id`), not full JSONPath.
- Captured values are written as current values (local), never to the shared value.
- The response panel shows what was set and what failed to match.

### 1.3 — OAuth 2.0 client credentials
- New `Auth` variant: token URL, client id, client secret, scope, credentials in Basic header or
  in the body. All fields accept `{{var}}`; the secret belongs in a current value.
- Token cache keyed by resolved token URL + client id + scope, kept out of synced files.
  Refetch shortly before `expires_in`, plus a "Get new token" button. No automatic retry on 401.
- Import maps Postman `oauth2` with `grant_type: client_credentials`; other grants stay
  `unsupported`. Export writes it back as Postman `oauth2`.

### 1.4 — Runner
- Choose a collection or folder, tick the requests, run them in order through the same send
  pipeline (auth, captures).
- Result table: name, status, time, captures; click a row for the response. Stop-on-failure
  toggle and cancel.
- No iterations, data files, parallel runs or flow control.

## Risks & mitigations

- **Pull while the app is open:** the next edit to a document overwrites the pulled version.
  Mitigation: reload action, README warning; the overwrite shows up as an uncommitted diff, so
  it is recoverable.
- **Secrets already in shared values:** existing tokens stay in environment files until moved.
  Mitigation: README tells the user to move them to current values before the first commit.
- **Orphaned local values** after a variable is deleted on another machine. Mitigation: drop
  entries whose variable id no longer exists on load.
- **Captures turn out too weak** for the imported scripts. Mitigation: revisit the QuickJS
  option, starting with a spike of WASM under the CSP on both WebKit variants.
- **macOS build fails or misbehaves:** found in step 1, before any feature depends on it.
- **Token endpoint quirks** (non-standard field names, no `expires_in`). Mitigation: treat a
  missing expiry as "fetch once per app session" and show the raw token response on error.

## Success metrics

- A log in → create → read → delete flow runs with one click and no copied values.
- After a week of use, `git log -p` in the data repository contains no token or secret.
- After `git pull` and a reload, the second machine shows the same collections and environments.
- Requests to client-credentials APIs are sent without pasting a token, including after expiry.

## Open questions

- How the current value appears in the variable tables: a second value column, or a per-row
  toggle. (The Description column was just removed to keep these tables narrow.)
- Whether the app should write the `.gitignore` itself; storage can only write `<id>.json`
  today, so that would need a Rust change.
- Whether capture rules should be written into the Postman export as a generated test script.
- What counts as a failure in the runner: transport error only, status ≥ 400, or a failed
  capture as well.
- Whether installers should be attached to a GitHub Release instead of staying run artifacts,
  which expire.
