# Pre-request and test scripts (`pm.*`), local values, runner

- Created: 2026-12-02 02:28
- Mode: hard (new dependencies, CSP change, schema change, untrusted code execution)
- Source: [docs/decisions/20261202-pm-scripts.md](../../docs/decisions/20261202-pm-scripts.md)
- Research: [codebase](research/research-01-codebase.md), [QuickJS/chai/crypto-js](research/research-02-quickjs-libs.md)

## Goal
- Postman-style pre-request and post-response scripts run in a QuickJS sandbox (Web Worker),
  with test results and console output in the response panel.
- Values written by scripts go to per-machine current values (`local.json`), never to synced files.
- A folder or collection can be run in order with a pass/fail report.

## Scope
In:
- Current (local) values for globals, collection and environment variables.
- QuickJS engine in a worker, CSP `'wasm-unsafe-eval'`, chai 4 + crypto-js inside the sandbox.
- `scripts {pre, post}` on collection, folder and request; migration from `postman.event`;
  export back to Postman `event`; per-collection trust.
- `pm.*` subset listed in the decision record, including legacy `tests[]`/`postman.*`.
- Scripts tab, Test Results and Console in the response panel, trust prompt, runner dialog.

Out:
- `pm.sendRequest`, `setNextRequest`, iterations/data files, lodash, moment, `pm.visualizer`,
  `pm.cookies`, `pm.vault`, async guest code waiting on host I/O.
- Git sync helpers from roadmap 1.1 (reload from disk, `.gitignore`) — separate plan.
- Script autocompletion / linting in the editor.
- Rust changes (none needed: `local.json` fits the existing `app` store kind).

## Deviation from the decision record
- Request scripts live in `RequestDef.scripts`, not on `RequestItem`: tabs edit `RequestDef`,
  so dirty tracking, save and scratch tabs work unchanged (research-01, "Model / tabs").

## Phases
| # | Phase | Status | File |
|---|---|---|---|
| 01 | Engine foundation + WebKit spike | done | [phase-01-engine-foundation.md](phase-01-engine-foundation.md) |
| 02 | Local (current) values | done | [phase-02-local-values.md](phase-02-local-values.md) |
| 03 | Script schema, migration, Postman round-trip | done | [phase-03-script-schema.md](phase-03-script-schema.md) |
| 04 | `pm.*` API in the sandbox | done | [phase-04-pm-api.md](phase-04-pm-api.md) |
| 05 | Send integration + UI + trust | done | [phase-05-send-integration-ui.md](phase-05-send-integration-ui.md) |
| 06 | Collection runner | done | [phase-06-runner.md](phase-06-runner.md) |

Status: pending | done | blocked

Order: the riskiest unknown (WASM under the CSP on WebKitGTK/WKWebView) first; then data
layers (02, 03); engine API (04) is pure and node-testable; UI last. 02 and 03 are independent.
The decision record's three releases collapse to two here: pre-request and post-response
share the same plumbing, so both land in 05 (release 1 = 01-05); the runner is 06 (release 2).

## Commands
- `export PATH=~/.nvm/versions/node/v24.22.1/bin:$PATH` (npm is not on PATH in the agent shell)
- `npm install` first: `node_modules` predates the 1.1.0 dependency changes.
- `npm run typecheck`, `npm test`, `npm run build`, `npm run dev` (browser preview, mock backend,
  CSP not applied).
- Native check: push a pre-release tag (`v1.2.0-alpha.N`) → CI `bundle` job builds .deb/.AppImage/.dmg.

## Open questions
1. Native verification of phase 01 needs a CI-built app. OK to push pre-release tags
   (`v1.2.0-alpha.N`), or add `workflow_dispatch` to the bundle job instead?
2. `pm.environment.unset(name)`: plan clears the local value only (never deletes the shared
   row). Postman deletes the variable. Acceptable?
3. Runner failure = transport error, script error or failed test; HTTP ≥ 400 alone is not a
   failure. Confirm.
4. Response body size passed to scripts: plan caps at 10 MB of text (larger → `text()` throws).
5. Current-value UI: plan adds a second "Current value" column to the variable tables
   (roadmap left column vs toggle open). Confirm.
