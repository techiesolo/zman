# Research 02 — QuickJS, chai, crypto-js

Sources: quickjs-emscripten README (github.com/justjake/quickjs-emscripten, fetched 2026-12-02),
`npm view`, and the chai/crypto-js tarballs.

## Packages (npm, 2026-12-02)
| Package | Version | Unpacked | License |
|---|---|---|---|
| quickjs-emscripten-core | 0.32.0 | 0.8 MB | MIT |
| @jitl/quickjs-wasmfile-release-sync | 0.32.0 | 0.65 MB | MIT |
| chai | 4.5.0 (pin 4.x) | `chai.js` UMD bundle 360 KB, no runtime deps needed | MIT |
| crypto-js | 4.2.0 | `crypto-js.js` UMD bundle 219 KB | MIT |

- README: smallest setup is `quickjs-emscripten-core` + `@jitl/quickjs-wasmfile-release-sync`
  (~1.3 MB). The full `quickjs-emscripten` ships four WASM copies (~9 MB) — do not use.
- Variant exports `./wasm` → `dist/emscripten-module.wasm`. The loader resolves the WASM with
  `new URL(..., import.meta.url)`; fallback is `newVariant(RELEASE_SYNC, { wasmModule })` with a
  module compiled by us (e.g. from a Vite `?url` import).
- chai 4.x matches what Postman embeds (`pm.expect` is chai 4 BDD). chai 5+/6 are ESM-only.
  `chai.js` and `crypto-js.js` are UMD: evaluated as a script inside QuickJS with a `module`/
  `exports` shim (or `self`), they define a global. Load with Vite `?raw`; check the packages'
  `exports` fields allow the subpath, else copy via an npm script.

## API facts used by the plan (names exact)
- Load: `newQuickJSWASMModuleFromVariant(RELEASE_SYNC)` (core) → `QuickJSWASMModule`.
- Runtime: `module.newRuntime()`, `runtime.setMemoryLimit(bytes)`,
  `runtime.setMaxStackSize(bytes)`, `runtime.setInterruptHandler(fn)`;
  helper `shouldInterruptAfterDeadline(deadlineMs)`. Limits apply to all contexts of a runtime.
- Context: `runtime.newContext()`, `ctx.evalCode(src, filename)` → `{value}|{error}`,
  `ctx.unwrapResult`, `ctx.dump(handle)`, `ctx.newFunction(name, fn)`, `ctx.newObject()`,
  `ctx.newString`, `ctx.setProp(ctx.global, name, handle)`, `ctx.getProp`.
- Handles must be disposed (`handle.dispose()`, `Scope.withScope`); `ctx.dispose()` throws on leaks.
- Promises: guest `async` code needs `runtime.executePendingJobs()` to make progress.
- Modules: `evalCode(src, name, { type: "module" })` — not needed; scripts are plain scripts.
- Browser support listed: Safari 11.1+, Chrome 63+. "Not audited", below 1.0.
- Not covered by README: CSP, Web Workers, Vite worker bundling → verified in phase 01.

## Design consequences
- Isolation comes from the interpreter: the guest global has only what we inject. No `fetch`,
  `XMLHttpRequest`, `import()`, timers, `__TAURI_INTERNALS__`.
- Guest data in/out via JSON strings (`ctx.newString(JSON.stringify(x))` + `JSON.parse` in a
  prelude; out via a host function receiving a string). Avoids handle bookkeeping per field.
- One runtime + context per job (one send's pre or post chain); dispose after. chai/crypto-js
  evaluated once per context; measure cost in phase 01 (target < 50 ms per job).
- CSP needed: `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self'`, and
  `connect-src` must also allow `'self'` if the WASM is fetched (or compile from bytes embedded).
