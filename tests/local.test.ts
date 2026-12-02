import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  collectionScope,
  emptyLocalValues,
  environmentScope,
  GLOBALS_SCOPE,
  isLocalValues,
  pruneLocalValues,
  varsFor,
  withCurrent,
} from "../src/lib/localValues";
import { exportEnvironment } from "../src/lib/postman/export";
import { kv, newCollection, newEnvironment } from "../src/model/factory";
import type { LocalValues } from "../src/model/types";

class MemoryStorage {
  private items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }
  getItem(name: string): string | null {
    return this.items.get(name) ?? null;
  }
  setItem(name: string, value: string): void {
    this.items.set(name, value);
  }
  removeItem(name: string): void {
    this.items.delete(name);
  }
  clear(): void {
    this.items.clear();
  }
}

const storage = new MemoryStorage();
type Store = typeof import("../src/store/app");
type Persist = typeof import("../src/store/persist");
let store: Store;
let persist: Persist;

beforeAll(async () => {
  (globalThis as { window?: unknown }).window = { addEventListener: () => undefined };
  (globalThis as { localStorage?: unknown }).localStorage = storage;
  store = await import("../src/store/app");
  persist = await import("../src/store/persist");
});

describe("withCurrent", () => {
  it("replaces values that have a current value and leaves the rest", () => {
    const a = kv("a", "shared-a");
    const b = kv("b", "shared-b");
    expect(withCurrent([a, b], { [a.id]: "mine" })).toEqual([{ ...a, value: "mine" }, b]);
  });

  it("treats an empty string as a real current value", () => {
    const a = kv("a", "shared");
    expect(withCurrent([a], { [a.id]: "" })?.[0]?.value).toBe("");
  });

  it("returns the rows unchanged without current values", () => {
    const rows = [kv("a", "1")];
    expect(withCurrent(rows, undefined)).toBe(rows);
    expect(withCurrent(undefined, {})).toBeUndefined();
  });
});

describe("varsFor", () => {
  it("applies current values per scope, keeps scope priority and never enables a disabled row", () => {
    const g = kv("host", "global-host");
    const c = kv("token", "collection-token");
    const disabled = kv("off", "x", false);
    const e = kv("token", "env-token");
    const collection = { ...newCollection(), variables: [c, disabled] };
    const environment = { ...newEnvironment(), variables: [e] };
    const local: LocalValues = {
      version: 1,
      values: {
        [GLOBALS_SCOPE]: { [g.id]: "my-host" },
        [collectionScope(collection.id)]: { [c.id]: "my-collection-token", [disabled.id]: "on?" },
        [environmentScope(environment.id)]: { [e.id]: "my-env-token" },
      },
    };
    const vars = varsFor([g], collection, environment, local);
    expect(vars.get("host")).toBe("my-host");
    expect(vars.get("token")).toBe("my-env-token");
    expect(vars.has("off")).toBe(false);
    expect(varsFor([g], collection, undefined, local).get("token")).toBe("my-collection-token");
  });

  it("ignores current values that belong to another collection or environment", () => {
    const row = kv("token", "shared");
    const collection = { ...newCollection(), variables: [row] };
    const local: LocalValues = { version: 1, values: { [collectionScope("other")]: { [row.id]: "wrong" } } };
    expect(varsFor([], collection, undefined, local).get("token")).toBe("shared");
  });
});

describe("pruneLocalValues", () => {
  it("drops scopes and variables that no longer exist", () => {
    const g = kv("g", "1");
    const c = kv("c", "2");
    const collection = { ...newCollection(), variables: [c] };
    const local: LocalValues = {
      version: 1,
      values: {
        [GLOBALS_SCOPE]: { [g.id]: "keep", gone: "drop" },
        [collectionScope(collection.id)]: { removed: "drop" },
        [collectionScope("deleted")]: { x: "drop" },
        [environmentScope("deleted")]: { y: "drop" },
      },
    };
    expect(pruneLocalValues(local, { globals: [g], collections: [collection], environments: [] })).toEqual({
      version: 1,
      values: { [GLOBALS_SCOPE]: { [g.id]: "keep" } },
    });
  });
});

describe("isLocalValues", () => {
  it("accepts the document shape and rejects anything else", () => {
    expect(isLocalValues({ version: 1, values: { globals: { a: "1" } } })).toBe(true);
    expect(isLocalValues({ version: 1, values: {} })).toBe(true);
    expect(isLocalValues({ version: 1, values: { globals: { a: 1 } } })).toBe(false);
    expect(isLocalValues({ version: 1, values: [] })).toBe(false);
    expect(isLocalValues({ version: 1 })).toBe(false);
    expect(isLocalValues(null)).toBe(false);
  });
});

function seedStore() {
  const collection = { ...newCollection("Shop"), variables: [kv("token", "shared-token")] };
  const environment = { ...newEnvironment("Staging"), variables: [kv("host", "shared-host")] };
  const globals = [kv("g", "shared-g")];
  store.useApp.setState({
    ready: true,
    collections: [collection],
    environments: [environment],
    activeEnvId: environment.id,
    globals,
    local: emptyLocalValues(),
  });
  return { collection, environment, globals };
}

describe("store current values", () => {
  beforeEach(() => storage.clear());

  it("sets, overrides and resets a current value used by scopeVars", () => {
    const { collection, environment } = seedStore();
    const app = store.useApp.getState();
    const hostId = environment.variables[0]!.id;
    app.setLocalValue(environmentScope(environment.id), hostId, "my-host");
    expect(store.scopeVars(store.useApp.getState(), collection).get("host")).toBe("my-host");
    app.setLocalValue(environmentScope(environment.id), hostId, undefined);
    expect(store.scopeVars(store.useApp.getState(), collection).get("host")).toBe("shared-host");
    expect(store.useApp.getState().local.values).toEqual({});
  });

  it("drops current values with the collection or environment they belong to", () => {
    const { collection, environment } = seedStore();
    const app = store.useApp.getState();
    app.setLocalValue(collectionScope(collection.id), collection.variables[0]!.id, "a");
    app.setLocalValue(environmentScope(environment.id), environment.variables[0]!.id, "b");
    app.deleteCollection(collection.id);
    app.deleteEnvironment(environment.id);
    expect(store.useApp.getState().local.values).toEqual({});
  });

  it("keeps shared values untouched so exports never contain current values", () => {
    const { environment } = seedStore();
    store.useApp.getState().setLocalValue(environmentScope(environment.id), environment.variables[0]!.id, "secret");
    const exported = exportEnvironment(store.useApp.getState().environments[0]!) as { values: { key: string; value: string }[] };
    expect(exported.values).toEqual([expect.objectContaining({ key: "host", value: "shared-host" })]);
    expect(JSON.stringify(exported)).not.toContain("secret");
  });
});

describe("local.json persistence", () => {
  beforeEach(() => storage.clear());

  it("writes current values to app/local only, then loads them back", async () => {
    const { environment } = seedStore();
    storage.setItem(`zman:environments/${environment.id}`, JSON.stringify(environment));
    persist.startPersistence(store.useApp, () => undefined);
    store.useApp.getState().setLocalValue(environmentScope(environment.id), environment.variables[0]!.id, "my-host");
    await persist.flushNow();

    const written = JSON.parse(storage.getItem("zman:app/local")!) as LocalValues;
    expect(written.values[environmentScope(environment.id)]).toEqual({ [environment.variables[0]!.id]: "my-host" });
    expect(storage.getItem(`zman:environments/${environment.id}`) ?? "").not.toContain("my-host");
    expect(storage.getItem("zman:app/state") ?? "").not.toContain("my-host");

    const loaded = await persist.loadAll();
    expect(loaded.problems).toEqual([]);
    expect(loaded.state.local).toEqual(written);
  });

  it("prunes current values of variables that are gone when loading", async () => {
    const environment = { ...newEnvironment("Staging"), variables: [kv("host", "h")] };
    storage.setItem(`zman:environments/${environment.id}`, JSON.stringify(environment));
    const stale: LocalValues = {
      version: 1,
      values: { [environmentScope(environment.id)]: { [environment.variables[0]!.id]: "keep", missing: "drop" }, [collectionScope("gone")]: { x: "drop" } },
    };
    storage.setItem("zman:app/local", JSON.stringify(stale));
    const loaded = await persist.loadAll();
    expect(loaded.state.local).toEqual({ version: 1, values: { [environmentScope(environment.id)]: { [environment.variables[0]!.id]: "keep" } } });
  });

  it("starts empty without local.json", async () => {
    const loaded = await persist.loadAll();
    expect(loaded.state.local).toEqual(emptyLocalValues());
    expect(loaded.problems).toEqual([]);
  });

  it("keeps a copy of a malformed local.json and starts empty", async () => {
    storage.setItem("zman:app/local", JSON.stringify({ version: 1, values: { globals: { a: 1 } } }));
    const loaded = await persist.loadAll();
    expect(loaded.state.local).toEqual(emptyLocalValues());
    expect(loaded.problems).toHaveLength(1);
    expect(loaded.problems[0]).toMatch(/^Could not read local\.json \(unexpected contents\)\. A copy was kept as local-broken-\d+\.json\.$/);
    const backups = [...Array(storage.length).keys()].map((i) => storage.key(i)).filter((k) => k?.startsWith("zman:app/local-broken-"));
    expect(backups).toHaveLength(1);
  });
});
