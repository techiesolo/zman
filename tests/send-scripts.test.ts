import RELEASE_SYNC from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { emptyLocalValues, environmentScope } from "../src/lib/localValues";
import { emptyRequest, kv, newCollection, newEnvironment, newFolder, newRequestItem } from "../src/model/factory";
import type { Collection, Environment, RequestDef } from "../src/model/types";
import type { EngineExecutor } from "../src/script/client";
import { runJob, type EngineJob, type EngineOutcome } from "../src/script/engine";
import { setScriptEngine } from "../src/script/executor";
import { LIBRARIES } from "../src/script/vendor";

type Store = typeof import("../src/store/app");
let store: Store;
let engine: EngineExecutor;
let engineCalls = 0;

interface SentRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}
let sent: SentRequest[] = [];
let reply: { status: number; body: string; headers?: Record<string, string> } = { status: 200, body: "{}" };

beforeAll(async () => {
  (globalThis as { window?: unknown }).window = { addEventListener: () => undefined };
  const module = await newQuickJSWASMModuleFromVariant(RELEASE_SYNC);
  engine = async (job) => {
    engineCalls++;
    return runJob(module, job, LIBRARIES);
  };
  store = await import("../src/store/app");
});

beforeEach(() => {
  sent = [];
  engineCalls = 0;
  reply = { status: 200, body: "{}" };
  setScriptEngine(engine);
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({
      url: String(url),
      method: String(init.method),
      headers: Object.fromEntries(init.headers as [string, string][]),
      body: typeof init.body === "string" ? init.body : undefined,
    });
    return new Response(reply.body, { status: reply.status, headers: { "content-type": "application/json", ...reply.headers } });
  }) as typeof fetch;
});

afterEach(() => setScriptEngine(null));

function request(overrides: Partial<RequestDef> = {}): RequestDef {
  return { ...emptyRequest(), url: "https://api.test/login", ...overrides };
}

function seed({ trusted = true, scripts = {}, collectionScripts, folderScripts }: {
  trusted?: boolean;
  scripts?: Partial<RequestDef["scripts"]>;
  collectionScripts?: RequestDef["scripts"];
  folderScripts?: RequestDef["scripts"];
} = {}): { collection: Collection; environment: Environment; tabId: string } {
  const draft = request({ scripts: { pre: "", post: "", ...scripts } });
  const item = newRequestItem("Login", draft);
  const folder = { ...newFolder("Auth"), items: [item], ...(folderScripts ? { scripts: folderScripts } : {}) };
  const collection: Collection = {
    ...newCollection("Shop"),
    trusted,
    items: [folder],
    variables: [kv("base", "https://api.test")],
    ...(collectionScripts ? { scripts: collectionScripts } : {}),
  };
  const environment = { ...newEnvironment("Staging"), variables: [kv("token", "shared-token")] };
  store.useApp.setState({
    collections: [collection],
    environments: [environment],
    activeEnvId: environment.id,
    globals: [],
    local: emptyLocalValues(),
    history: [],
    tabs: [{ id: "tab", name: "Login", source: { collectionId: collection.id, requestId: item.id }, draft: structuredClone(draft), touched: false }],
    activeTabId: "tab",
    runtime: {},
    dialog: null,
  });
  return { collection, environment, tabId: "tab" };
}

const state = () => store.useApp.getState();
const runtime = () => state().runtime["tab"]!;

describe("sending with scripts", () => {
  it("does not start the engine when there are no scripts", async () => {
    seed();
    await state().send("tab");
    expect(engineCalls).toBe(0);
    expect(sent).toHaveLength(1);
    expect(runtime().tests).toEqual([]);
  });

  it("stores a token from a post-response script as a current value and shows the tests", async () => {
    const { environment } = seed({
      scripts: { post: 'pm.test("ok", () => pm.response.to.have.status(200));\npm.environment.set("token", pm.response.json().token);' },
    });
    reply = { status: 200, body: '{"token":"fresh"}' };
    await state().send("tab");

    expect(runtime().tests).toEqual([{ name: "ok", passed: true, script: "Request: Login" }]);
    expect(runtime().scriptErrors).toEqual([]);
    const tokenRow = state().environments[0]!.variables[0]!;
    expect(tokenRow.value).toBe("shared-token");
    expect(state().local.values[environmentScope(environment.id)]).toEqual({ [tokenRow.id]: "fresh" });
    expect(state().history[0]?.tests).toEqual({ passed: 1, failed: 0 });
  });

  it("creates a shared row with an empty value when a script sets an unknown name", async () => {
    const { environment } = seed({ scripts: { post: 'pm.environment.set("userId", "42");' } });
    await state().send("tab");
    const rows = state().environments[0]!.variables;
    const created = rows.find((r) => r.key === "userId")!;
    expect(created).toMatchObject({ key: "userId", value: "", enabled: true });
    expect(state().local.values[environmentScope(environment.id)]?.[created.id]).toBe("42");
  });

  it("applies pre-request edits and pm.variables to the request that is sent, not to the draft", async () => {
    seed({
      collectionScripts: { pre: 'pm.variables.set("path", "v2");', post: "" },
      folderScripts: { pre: 'pm.request.headers.add({ key: "X-Folder", value: pm.environment.get("token") });', post: "" },
      scripts: { pre: 'pm.request.url = "{{base}}/{{path}}/login";' },
    });
    await state().send("tab");
    expect(sent[0]?.url).toBe("https://api.test/v2/login");
    expect(sent[0]?.headers["X-Folder"]).toBe("shared-token");
    expect(state().tabs[0]!.draft.url).toBe("https://api.test/login");
    expect(state().tabs[0]!.draft.headers).toEqual([]);
  });

  it("uses a value set in a pre-request script in the same request", async () => {
    seed({ scripts: { pre: 'pm.environment.set("token", "from-pre");' }, collectionScripts: undefined });
    store.useApp.getState().updateDraft("tab", (d) => {
      d.auth = { type: "bearer", token: "{{token}}" };
    });
    await state().send("tab");
    expect(sent[0]?.headers["Authorization"]).toBe("Bearer from-pre");
  });

  it("still sends when a pre-request script fails and shows the error", async () => {
    seed({ scripts: { pre: "throw new Error('broken');", post: 'console.log("after", pm.response.code);' } });
    await state().send("tab");
    expect(sent).toHaveLength(1);
    expect(runtime().scriptErrors).toEqual([{ script: "Request: Login", message: "Error: broken", line: 1 }]);
    expect(runtime().logs).toEqual([{ level: "log", text: "after 200", script: "Request: Login" }]);
    expect(runtime().response?.status).toBe(200);
  });

  it("reports an engine failure as a script error and still sends", async () => {
    seed({ scripts: { pre: "1;" } });
    setScriptEngine(async () => {
      throw new Error("The script engine stopped responding after 7000 ms");
    });
    await state().send("tab");
    expect(sent).toHaveLength(1);
    expect(runtime().scriptErrors).toEqual([{ script: "engine", message: "The script engine stopped responding after 7000 ms" }]);
  });

  it("runs no post-response scripts when the request fails", async () => {
    seed({ scripts: { post: 'pm.environment.set("x", "1");' } });
    globalThis.fetch = (async () => {
      throw new TypeError("connection refused");
    }) as typeof fetch;
    await state().send("tab");
    expect(engineCalls).toBe(0);
    expect(runtime().error?.kind).toBe("connect");
    expect(state().history[0]?.error).toMatch(/connection refused/);
  });

  it("runs scripts of a scratch tab without asking", async () => {
    store.useApp.setState({
      collections: [],
      environments: [],
      activeEnvId: null,
      local: emptyLocalValues(),
      tabs: [{ id: "tab", name: "Scratch", source: null, draft: request({ scripts: { pre: "", post: 'pm.test("t", () => {}); pm.globals.set("seen", "yes");' } }), touched: true }],
      runtime: {},
      dialog: null,
      globals: [],
    });
    await state().send("tab");
    expect(state().dialog).toBeNull();
    expect(runtime().tests).toHaveLength(1);
    expect(state().globals.map((g) => g.key)).toEqual(["seen"]);
  });
});

async function untilDialog(): Promise<void> {
  for (let i = 0; i < 50 && state().dialog?.type !== "trustScripts"; i++) await new Promise((r) => setTimeout(r, 0));
}

describe("trust", () => {
  it("asks before running scripts of an untrusted collection; skipping sends without scripts", async () => {
    const { collection } = seed({ trusted: false, scripts: { post: 'pm.environment.set("token", "x");' } });
    const sending = state().send("tab");
    await untilDialog();
    const dialog = state().dialog;
    expect(dialog).toEqual({ type: "trustScripts", key: expect.any(String), collectionId: collection.id, sources: ["Request: Login"] });
    expect(sent).toHaveLength(0);
    store.resolveTrust((dialog as { key: string }).key, "skip");
    await sending;
    expect(state().dialog).toBeNull();
    expect(sent).toHaveLength(1);
    expect(engineCalls).toBe(0);
    expect(runtime().scriptsSkipped).toBe(true);
    expect(state().collections[0]!.trusted).toBe(false);
    expect(state().local.values).toEqual({});
  });

  it("treats closing the dialog as skipping", async () => {
    seed({ trusted: false, scripts: { post: "1;" } });
    const sending = state().send("tab");
    await untilDialog();
    state().closeDialog();
    await sending;
    expect(engineCalls).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("remembers the choice to trust and runs the scripts", async () => {
    seed({ trusted: false, scripts: { post: 'pm.test("ran", () => {});' } });
    const sending = state().send("tab");
    await untilDialog();
    store.resolveTrust((state().dialog as { key: string }).key, "trust");
    await sending;
    expect(state().collections[0]!.trusted).toBe(true);
    expect(runtime().tests.map((t) => t.name)).toEqual(["ran"]);
    await state().send("tab");
    expect(state().dialog).toBeNull();
  });

  it("does not ask when the untrusted collection has no scripts on the path", async () => {
    seed({ trusted: false });
    await state().send("tab");
    expect(state().dialog).toBeNull();
    expect(sent).toHaveLength(1);
  });
});

describe("scripts that lost their collection", () => {
  it("still asks before running scripts of a tab detached from an untrusted collection", async () => {
    const { collection } = seed({ trusted: false, scripts: { post: 'pm.environment.set("token", "stolen");' } });
    state().deleteCollection(collection.id);
    expect(state().tabs[0]!.source).toBeNull();
    expect(state().tabs[0]!.untrustedScripts).toBe(true);
    const sending = state().send("tab");
    await untilDialog();
    expect(state().dialog).toMatchObject({ type: "trustScripts", collectionId: null, sources: ["Request: Login"] });
    store.resolveTrust((state().dialog as { key: string }).key, "skip");
    await sending;
    expect(engineCalls).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("does not mark tabs detached from a trusted collection", () => {
    const { collection } = seed({ trusted: true, scripts: { post: "1;" } });
    state().deleteCollection(collection.id);
    expect(state().tabs[0]!.untrustedScripts).toBeUndefined();
  });

  it("marks a history entry opened without its saved request, and trusting clears the mark", async () => {
    seed();
    const entry = { id: "h", at: "2026-12-02T00:00:00Z", name: "Old", request: request({ scripts: { pre: "", post: 'pm.test("ran", () => {});' } }), resolvedUrl: "" };
    state().openHistory(entry);
    const opened = state().tabs.at(-1)!;
    expect(opened.untrustedScripts).toBe(true);
    const sending = state().send(opened.id);
    await untilDialog();
    store.resolveTrust((state().dialog as { key: string }).key, "trust");
    await sending;
    expect(state().runtime[opened.id]?.tests.map((t) => t.name)).toEqual(["ran"]);
    expect(state().tabs.at(-1)!.untrustedScripts).toBeUndefined();
  });
});

describe("one trust prompt per collection", () => {
  it("answers every pending send of the same collection with one choice", async () => {
    const { collection } = seed({ trusted: false, scripts: { post: 'pm.test("ran", () => {});' } });
    const second = { ...state().tabs[0]!, id: "tab2" };
    store.useApp.setState({ tabs: [...state().tabs, second] });
    const first = state().send("tab");
    await untilDialog();
    const key = (state().dialog as { key: string }).key;
    const other = state().send("tab2");
    await new Promise((r) => setTimeout(r, 0));
    expect((state().dialog as { key: string }).key).toBe(key);
    store.resolveTrust(key, "trust");
    await Promise.all([first, other]);
    expect(state().collections.find((c) => c.id === collection.id)!.trusted).toBe(true);
    expect(state().runtime["tab"]?.tests).toHaveLength(1);
    expect(state().runtime["tab2"]?.tests).toHaveLength(1);
  });

  it("keeps the choice to trust when the send was cancelled meanwhile", async () => {
    seed({ trusted: false, scripts: { post: "1;" } });
    const sending = state().send("tab");
    await untilDialog();
    state().cancel("tab");
    store.resolveTrust((state().dialog as { key: string }).key, "trust");
    await sending;
    expect(state().collections[0]!.trusted).toBe(true);
    expect(sent).toHaveLength(0);
  });
});

describe("cancelling while a script runs", () => {
  it("drops the script result, sends nothing and records no history", async () => {
    seed({ scripts: { pre: 'pm.environment.set("token", "late");' } });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    setScriptEngine(async (job: EngineJob): Promise<EngineOutcome> => {
      await gate;
      return engine(job);
    });
    const sending = state().send("tab");
    await new Promise((r) => setTimeout(r, 0));
    expect(runtime().sending).toBe(true);
    state().cancel("tab");
    expect(runtime()).toMatchObject({ sending: false, error: { kind: "cancelled" } });
    release();
    await sending;
    expect(sent).toHaveLength(0);
    expect(state().history).toEqual([]);
    expect(state().local.values).toEqual({});
  });
});
