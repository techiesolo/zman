# zman

A desktop API client in the style of Postman that keeps everything on your computer. There is no
account, no sync, no telemetry and no update check: the only network traffic the app produces is
the requests you send yourself.

Runs on Linux (built for Ubuntu) and macOS. Built with Tauri 2 (Rust) and React.

## Features

- **Collections** with nested folders: create, rename, duplicate, delete, drag to reorder, filter.
- **Requests**: any HTTP method; query parameters kept in sync with the URL; `:name` path
  variables; headers; bodies as raw text (JSON, XML, HTML, JavaScript, plain text), form-data with
  text and file parts, x-www-form-urlencoded, a binary file, or GraphQL.
- **Authorization**: Basic, Bearer token and API key (header or query), set on a request or
  inherited from its folder or collection.
- **Variables**: `{{name}}` anywhere in the URL, headers, body and auth. Scopes, lowest to highest
  priority: globals, collection, active environment. Each variable has a shared value and an
  optional current value that stays on this computer. Unresolved names are underlined in red.
  Built in: `{{$guid}}`, `{{$randomUUID}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`.
- **Responses**: status, time and size; body as pretty-printed or raw text, or as a sandboxed HTML
  preview (scripts do not run); headers; cookies; copy or save to a file.
- **Tabs and history**: several requests open at once, unsaved-change markers, tabs restored on
  the next start, and the last 500 sent requests one click away.
- **Scripts**: pre-request and post-response scripts on requests, folders and collections, with
  `pm.test`, `pm.expect`, `pm.response`, `pm.request`, variables and crypto-js. See [Scripts](#scripts).
- **Runner**: run the saved requests of a collection or folder in order, scripts included, with a
  pass/fail report. "Run collection…" / "Run folder…" in the sidebar menu.
- **Postman import**: collections in the v2.1 and v2.0 formats, environment files and globals
  files. Drop the files on the Import dialog, choose them, or paste the JSON.
- **Postman export**: a collection as a v2.1 file, an environment as a Postman environment file.
- **cURL**: copy any request as a cURL command; paste a cURL command into the URL field or the
  Import dialog to turn it into a request.
- **Settings**: request timeout, follow redirects, SSL certificate verification, proxy, light or
  dark theme.

### Not supported

- Parts of the Postman script API: `pm.sendRequest`, `setNextRequest`, `pm.cookies`,
  `pm.visualizer`, `pm.vault`, and modules other than `crypto-js` and `chai`. See [Scripts](#scripts).
- OAuth 2.0 and the other Postman auth types beyond Basic, Bearer and API key. They are also kept
  for export; requests that use them are sent without authorization.
- WebSocket, gRPC, mock servers and saved example responses. The runner has no iterations or
  data files.

## Scripts

Requests, folders and collections each have a pre-request and a post-response script (the
Scripts tab of a request, or the Scripts section of a folder or collection). For one send they
run in this order: collection, folders from the outermost in, then the request; the
post-response scripts run the same way once the response has arrived. Results show under Tests
and Console in the response panel.

Scripts run in a QuickJS interpreter inside a Web Worker. They cannot reach the network, your
files or the rest of the app; each script may run for 5 seconds. A script that fails is reported
and the request is still sent.

Supported:

- `pm.test`, `pm.test.skip`, `pm.expect` (Chai 4, as in Postman), `pm.response` (`code`,
  `status`, `headers`, `responseTime`, `responseSize`, `text()`, `json()`, and
  `pm.response.to.have.status/header/body/jsonBody`, `pm.response.to.be.ok/success/error/clientError/serverError/json`).
- `pm.request`: read in both scripts; in a pre-request script change `method`, `url`, `headers`
  (`add`, `upsert`, `remove`) and a raw body. Changes apply to the request being sent, not to the
  saved request.
- `pm.environment`, `pm.collectionVariables`, `pm.globals` (`get`, `set`, `unset`, `has`,
  `clear`, `toObject`), and `pm.variables` (all scopes; `set` lasts for this send only).
- `pm.info`, `console.log/info/warn/error`, `require('crypto-js')`, `require('chai')`,
  `CryptoJS`, `atob`, `btoa`.
- The older API: `tests["name"] = …`, `responseBody`, `responseCode`, `responseHeaders`,
  `responseTime`, `postman.setEnvironmentVariable` and the other `postman.*` variable calls.

Not supported, and failing with "… is not supported in zman": `pm.sendRequest`,
`pm.execution.setNextRequest`, `postman.setNextRequest`, `pm.cookies`, `pm.visualizer`,
`pm.vault`, other modules, and tests that wait on promises. The Import dialog lists what an
imported collection uses from this list.

**Where values go.** A script that sets a variable writes its current value (see
[Where your data is](#where-your-data-is)), never the shared value, so tokens set by scripts
are not exported. Setting a name that does not exist adds it with an empty shared value.
`unset` clears the current value.

**Runner.** The runner sends the saved version of each ticked request, one after another, and
values set by one request's scripts are visible to the next. A request fails when it cannot be
sent, a script throws, or a test fails; an HTTP error status alone is not a failure. Options:
stop at the first failure, and a delay between requests. Every request also goes into history.

**Trust.** Imported collections, and collections from earlier versions of zman, start
untrusted. The first time one of their scripts would run, zman asks whether to run it; "Send
without scripts" sends the request as is. The choice to trust is kept, and can be changed under
the collection's General settings. A trusted script can read your variables, tokens included,
and put them into a request, so only trust collections from people you trust.

## Install

The `Build` workflow in GitHub Actions builds the installers when a version tag is pushed
(`git tag v1.1.0 && git push origin v1.1.0`) and attaches them to that run as artifacts. Pushes
to `main` and pull requests only run the tests.

- **Ubuntu**: `sudo apt install ./zman_1.1.0_amd64.deb`, or make the `.AppImage` executable and
  run it. The `.deb` needs Ubuntu 22.04 or newer.
- **macOS** (13.3 or newer, Intel and Apple Silicon): open the `.dmg` and drag zman to
  Applications. The build is not signed with an Apple Developer ID, so macOS blocks the first
  launch. Open it once, dismiss the warning, then allow it under System Settings → Privacy &
  Security → Open Anyway. Alternatively: `xattr -dr com.apple.quarantine /Applications/zman.app`.

## Build from source

Requirements: Node 22 or newer, Rust (stable, from [rustup](https://rustup.rs)), and the system
libraries Tauri needs.

Ubuntu:

```bash
sudo apt update && sudo apt install -y build-essential cmake curl wget file pkg-config \
  libwebkit2gtk-4.1-dev libssl-dev libxdo-dev libayatana-appindicator3-dev librsvg2-dev
```

macOS: `xcode-select --install`.

Then:

```bash
npm install
npm run tauri dev      # run the app with hot reload
npm run tauri build    # installers in src-tauri/target/release/bundle/
```

If the AppImage step fails on a recent distribution while stripping libraries, run
`NO_STRIP=1 npm run tauri build`.

### Tests

```bash
npm test                                                        # TypeScript core (Vitest)
cargo test --manifest-path src-tauri/Cargo.toml -p zman-core    # HTTP engine and storage
```

### Browser preview

`npm run dev` serves the interface at http://localhost:1420 without the Rust side. In that mode
data lives in the browser's `localStorage` and requests go through `fetch`, so they are subject
to CORS. It exists for working on the interface; use the desktop app for real work.

## Where your data is

| System | Folder |
| --- | --- |
| Linux | `~/.local/share/com.techiesolo.zman/` |
| macOS | `~/Library/Application Support/com.techiesolo.zman/` |

```
collections/<id>.json     one file per collection
environments/<id>.json    one file per environment
globals.json              global variables
local.json                current values of variables, for this computer only
history.json              the last 500 sent requests
state.json                open tabs, active environment, settings, layout
```

The files are plain JSON. To back up or move your data, copy the folder while the app is closed.
Settings shows the exact path.

A variable has a shared value, kept in its collection, environment or globals file and written to
exports, and can have a current value, kept in `local.json`. The current value wins when set. Put
tokens and passwords in current values: they are never exported, and `local.json` is the one file
to leave out if you copy or sync the collection and environment files to another computer.

**Variable values, tokens and passwords are stored as plain text** in these files, and sent
requests (including their headers) are kept in `history.json`. Cookies are kept in memory only
and are gone when the app closes.

## Keyboard shortcuts

Use Cmd instead of Ctrl on macOS.

| Shortcut | Action |
| --- | --- |
| Ctrl+Enter | Send the request |
| Ctrl+S | Save the request |
| Ctrl+T | New tab |
| Ctrl+W | Close the tab |

On macOS the system menu also binds Cmd+W to closing the window, and it may win over the app's
own handling. Use the × on the tab there if it does.

## How it is put together

```
src/model/        data model shared by everything
src/lib/          Postman import and export, cURL, variables, URL handling, request building
src/store/        application state (Zustand) and persistence
src/backend/      the interface to the native side, plus the browser stand-in
src/components/   the React interface
src-tauri/core/   Rust: HTTP engine (reqwest) and JSON file storage, no GUI dependencies
src-tauri/src/    Rust: Tauri commands and file dialogs
tests/            Vitest suites and Postman fixtures
```

Rust does only what a webview cannot: sending HTTP without CORS limits and reading and writing
files. The interface resolves variables and authorization itself and hands the Rust side a fully
built request. The webview's content security policy allows no remote origins, so the interface
cannot contact any server on its own.

### Interface components

Controls come from [shadcn/ui](https://ui.shadcn.com) on Radix and Tailwind CSS. They are plain
files in `src/components/ui/` (lower-case names), added with `npx shadcn add <component>` and
edited in place: sizes are tighter than the shadcn defaults. Colors, radius and type scale are
CSS variables in `src/index.css`, with a `.dark` block for the dark theme. Fonts are the system
ones; nothing is loaded from the network.
