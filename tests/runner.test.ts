import RELEASE_SYNC from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { emptyLocalValues, environmentScope } from "../src/lib/localValues";
import { clampDelay, isFailure, listRunnable, runSequence, type RunnableItem, type RunOutcome, type RunRow } from "../src/lib/runner";
import { emptyRequest, kv, newCollection, newEnvironment, newFolder, newRequestItem } from "../src/model/factory";
import type { Collection, RequestDef } from "../src/model/types";
import { runJob } from "../src/script/engine";
import { setScriptEngine } from "../src/script/executor";
import { LIBRARIES } from "../src/script/vendor";

function req(name: string, overrides: Partial<RequestDef> = {}) {
  return newRequestItem(name, { ...emptyRequest(), url: `https://api.test/${name.toLowerCase()}`, ...overrides });
}

function tree(): Collection {
  const inner = { ...newFolder("Inner"), items: [req("C")] };
  const outer = { ...newFolder("Outer"), items: [req("B"), inner] };
  return { ...newCollection("Shop"), items: [req("A"), outer, req("D")] };
}

describe("listRunnable", () => {
  it("lists requests in document order with their folder path", () => {
    expect(listRunnable(tree(), null).map((i) => [i.name, i.path.join("/"), i.method])).toEqual([
      ["A", "", "GET"],
      ["B", "Outer", "GET"],
      ["C", "Outer/Inner", "GET"],
      ["D", "", "GET"],
    ]);
  });

  it("lists only a folder's subtree, relative to it", () => {
    const collection = tree();
    const outer = collection.items[1]!;
    expect(listRunnable(collection, outer.id).map((i) => [i.name, i.path.join("/")])).toEqual([
      ["B", ""],
      ["C", "Inner"],
    ]);
  });

  it("returns nothing for a missing folder or a request id", () => {
    const collection = tree();
    expect(listRunnable(collection, "missing")).toEqual([]);
    expect(listRunnable(collection, collection.items[0]!.id)).toEqual([]);
  });
});

const ok: RunOutcome = { response: null, error: null, tests: [{ name: "t", passed: true, script: "s" }], logs: [], scriptErrors: [] };

describe("isFailure", () => {
  it("fails on transport errors, script errors and failed tests, not on HTTP status alone", () => {
    expect(isFailure(ok)).toBe(false);
    expect(isFailure({ ...ok, error: { kind: "connect", message: "x" } })).toBe(true);
    expect(isFailure({ ...ok, error: { kind: "cancelled", message: "x" } })).toBe(false);
    expect(isFailure({ ...ok, scriptErrors: [{ script: "s", message: "m" }] })).toBe(true);
    expect(isFailure({ ...ok, tests: [{ name: "t", passed: false, script: "s" }] })).toBe(true);
    expect(isFailure({ ...ok, tests: [{ name: "t", passed: true, skipped: true, script: "s" }] })).toBe(false);
    const notFound = { status: 404, statusText: "Not Found", httpVersion: "", headers: [], body: { kind: "text" as const, text: "" }, sizeBytes: 0, timeMs: 1, finalUrl: "" };
    expect(isFailure({ ...ok, tests: [], response: notFound })).toBe(false);
  });
});

describe("clampDelay", () => {
  it("keeps delays between 0 and 10 seconds", () => {
    expect(clampDelay(-5)).toBe(0);
    expect(clampDelay(Number.NaN)).toBe(0);
    expect(clampDelay(250.4)).toBe(250);
    expect(clampDelay(99_999)).toBe(10_000);
  });
});

describe("runSequence", () => {
  const items: RunnableItem[] = ["A", "B", "C"].map((name) => ({ requestId: name, name, method: "GET", path: [] }));

  function hooks(outcomes: (RunOutcome | null)[], cancelAfter?: number) {
    const updates: [number, RunRow["state"]][] = [];
    const sleeps: number[] = [];
    const executed: string[] = [];
    let cancelled = false;
    return {
      updates,
      sleeps,
      executed,
      hooks: {
        async execute(item: RunnableItem, index: number) {
          executed.push(item.name);
          if (cancelAfter === index) cancelled = true;
          return outcomes[index] ?? null;
        },
        onUpdate: (index: number, row: RunRow) => updates.push([index, row.state]),
        isCancelled: () => cancelled,
        sleep: async (ms: number) => void sleeps.push(ms),
      },
    };
  }

  it("runs everything in order and counts results", async () => {
    const failed: RunOutcome = { ...ok, tests: [{ name: "t", passed: false, script: "s" }] };
    const h = hooks([ok, failed, ok]);
    const summary = await runSequence(items, { stopOnFailure: false, delayMs: 0 }, h.hooks);
    expect(summary).toEqual({ passed: 2, failed: 1, cancelled: 0, skipped: 0 });
    expect(h.executed).toEqual(["A", "B", "C"]);
    expect(h.updates).toEqual([
      [0, "running"],
      [0, "passed"],
      [1, "running"],
      [1, "failed"],
      [2, "running"],
      [2, "passed"],
    ]);
  });

  it("stops at the first failure when asked", async () => {
    const h = hooks([{ ...ok, error: { kind: "timeout", message: "t" } }, ok, ok]);
    const summary = await runSequence(items, { stopOnFailure: true, delayMs: 0 }, h.hooks);
    expect(summary).toEqual({ passed: 0, failed: 1, cancelled: 0, skipped: 2 });
    expect(h.executed).toEqual(["A"]);
  });

  it("marks the running request cancelled and skips the rest", async () => {
    const h = hooks([ok, null, ok]);
    const summary = await runSequence(items, { stopOnFailure: false, delayMs: 0 }, h.hooks);
    expect(summary).toEqual({ passed: 1, failed: 0, cancelled: 1, skipped: 1 });
    expect(h.updates.at(-2)).toEqual([1, "cancelled"]);
    expect(h.updates.at(-1)).toEqual([2, "skipped"]);
  });

  it("treats a result that arrives after cancelling as cancelled", async () => {
    const h = hooks([ok, ok, ok], 0);
    const summary = await runSequence(items, { stopOnFailure: false, delayMs: 0 }, h.hooks);
    expect(summary).toEqual({ passed: 0, failed: 0, cancelled: 1, skipped: 2 });
  });

  it("waits between requests but not after the last", async () => {
    const h = hooks([ok, ok, ok]);
    await runSequence(items, { stopOnFailure: false, delayMs: 300 }, h.hooks);
    expect(h.sleeps).toEqual([300, 300]);
  });
});

describe("startRun", () => {
  type Store = typeof import("../src/store/app");
  type Runner = typeof import("../src/store/runner");
  let store: Store;
  let runner: Runner;
  let sent: { url: string; auth: string | undefined }[] = [];
  let hold: Promise<void> | null = null;
  let module: Awaited<ReturnType<typeof newQuickJSWASMModuleFromVariant>>;

  beforeAll(async () => {
    (globalThis as { window?: unknown }).window = { addEventListener: () => undefined };
    module = await newQuickJSWASMModuleFromVariant(RELEASE_SYNC);
    store = await import("../src/store/app");
    runner = await import("../src/store/runner");
  });

  afterEach(() => setScriptEngine(null));

  beforeEach(() => {
    setScriptEngine(async (job) => runJob(module, job, LIBRARIES));
    sent = [];
    hold = null;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      const headers = Object.fromEntries(init.headers as [string, string][]);
      sent.push({ url: String(url), auth: headers["Authorization"] });
      if (hold) {
        await new Promise<void>((resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
          void hold!.then(resolve);
        });
      }
      const body = String(url).endsWith("/login") ? '{"token":"abc"}' : '{"ok":true}';
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  });

  function seedFlow(trusted = true) {
    const login = req("Login", { scripts: { pre: "", post: 'pm.test("ok", () => pm.response.to.have.status(200)); pm.environment.set("token", pm.response.json().token);' } });
    const me = req("Me", { auth: { type: "bearer", token: "{{token}}" }, scripts: { pre: "", post: 'pm.test("authorized", () => pm.expect(pm.request.headers.get("Authorization")).to.equal("Bearer abc"));' } });
    const collection: Collection = { ...newCollection("Flow"), trusted, items: [login, me] };
    const environment = { ...newEnvironment("Dev"), variables: [kv("token", "")] };
    store.useApp.setState({
      collections: [collection],
      environments: [environment],
      activeEnvId: environment.id,
      globals: [],
      local: emptyLocalValues(),
      history: [],
      dialog: null,
    });
    return { collection, environment };
  }

  it("runs a login flow where the second request uses the token from the first", async () => {
    const { collection, environment } = seedFlow();
    const rows: RunRow[] = [];
    const items = listRunnable(collection, null);
    const handle = runner.startRun({ collectionId: collection.id, items, options: { stopOnFailure: false, delayMs: 0 }, runScripts: true, onUpdate: (i, row) => (rows[i] = row) });
    const summary = await handle.done;
    expect(summary).toEqual({ passed: 2, failed: 0, cancelled: 0, skipped: 0 });
    expect(sent.map((s) => s.auth)).toEqual([undefined, "Bearer abc"]);
    expect(rows.map((r) => r.outcome?.tests.map((t) => t.passed))).toEqual([[true], [true]]);
    const tokenId = environment.variables[0]!.id;
    expect(store.useApp.getState().local.values[environmentScope(environment.id)]).toEqual({ [tokenId]: "abc" });
    expect(store.useApp.getState().history.map((h) => [h.name, h.tests])).toEqual([
      ["Me", { passed: 1, failed: 0 }],
      ["Login", { passed: 1, failed: 0 }],
    ]);
  });

  it("does not run scripts of an untrusted collection, even when asked", async () => {
    const { collection } = seedFlow(false);
    expect(runner.untrustedScriptSources(collection.id, listRunnable(collection, null))).toEqual(["Request: Login", "Request: Me"]);
    const handle = runner.startRun({ collectionId: collection.id, items: listRunnable(collection, null), options: { stopOnFailure: false, delayMs: 0 }, runScripts: true, onUpdate: () => undefined });
    await handle.done;
    expect(sent.map((s) => s.auth)).toEqual([undefined, "Bearer "]);
    expect(store.useApp.getState().local.values).toEqual({});
  });

  it("skips scripts when run without them", async () => {
    const { collection } = seedFlow();
    const rows: RunRow[] = [];
    const handle = runner.startRun({ collectionId: collection.id, items: listRunnable(collection, null), options: { stopOnFailure: false, delayMs: 0 }, runScripts: false, onUpdate: (i, row) => (rows[i] = row) });
    await handle.done;
    expect(rows.map((r) => r.outcome?.tests.length)).toEqual([0, 0]);
  });

  it("cancels the request in flight and skips the rest", async () => {
    const { collection } = seedFlow();
    let release!: () => void;
    hold = new Promise<void>((resolve) => (release = resolve));
    const rows: RunRow[] = [];
    const handle = runner.startRun({ collectionId: collection.id, items: listRunnable(collection, null), options: { stopOnFailure: false, delayMs: 0 }, runScripts: true, onUpdate: (i, row) => (rows[i] = row) });
    for (let i = 0; i < 50 && sent.length === 0; i++) await new Promise((r) => setTimeout(r, 0));
    handle.cancel();
    const summary = await handle.done;
    release();
    expect(summary).toEqual({ passed: 0, failed: 0, cancelled: 1, skipped: 1 });
    expect(rows.map((r) => r.state)).toEqual(["cancelled", "skipped"]);
    expect(sent).toHaveLength(1);
    expect(store.useApp.getState().history).toEqual([]);
  });
});
