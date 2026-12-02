import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { exportCollection } from "../src/lib/postman/export";
import { importPostmanJson, type CollectionImport } from "../src/lib/postman/import";
import { liftScripts, lowerScripts } from "../src/lib/postman/scripts";
import { cloneCollection } from "../src/lib/tree";
import { emptyRequest, newCollection, newFolder, newRequestItem } from "../src/model/factory";
import type { Collection, FolderItem, RequestItem } from "../src/model/types";
import { migrateCollection, scriptsOr } from "../src/store/migrate";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

function stripIds<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (key, v) => (key === "id" ? undefined : v))) as T;
}

function scripted(): CollectionImport {
  const result = importPostmanJson(fixture("scripts.postman_collection.json"));
  if (result.kind !== "collection") throw new Error("expected a collection");
  return result;
}

const event = (listen: string, exec: unknown) => ({ listen, script: { type: "text/javascript", exec } });

describe("liftScripts", () => {
  it("moves prerequest and test sources into pre and post and keeps other events", () => {
    const other = event("beforeSend", ["x"]);
    expect(liftScripts([event("prerequest", ["a", "b"]), other, event("test", "c")])).toEqual({
      scripts: { pre: "a\nb", post: "c" },
      rest: [other],
    });
  });

  it("joins several events of the same kind with a blank line", () => {
    expect(liftScripts([event("test", ["one"]), event("test", ["two"])]).scripts).toEqual({ pre: "", post: "one\n\ntwo" });
  });

  it("drops empty scripts and reports no scripts when all are empty", () => {
    expect(liftScripts([event("prerequest", [""]), event("test", "  ")])).toEqual({ scripts: undefined, rest: undefined });
  });

  it("leaves disabled scripts in the passthrough so they neither run nor come back enabled", () => {
    const disabled = { listen: "prerequest", disabled: true, script: { type: "text/javascript", exec: ["pm.environment.set('token', 'x');"] } };
    const lifted = liftScripts([disabled, event("test", ["ok"])]);
    expect(lifted).toEqual({ scripts: { pre: "", post: "ok" }, rest: [disabled] });
    expect(lowerScripts(lifted.scripts, lifted.rest)).toEqual([disabled, event("test", ["ok"])]);
  });

  it("accepts missing or malformed events", () => {
    expect(liftScripts(undefined)).toEqual({ scripts: undefined, rest: undefined });
    expect(liftScripts("nope")).toEqual({ scripts: undefined, rest: undefined });
    expect(liftScripts([null, { listen: 3 }])).toEqual({ scripts: undefined, rest: [null, { listen: 3 }] });
    expect(liftScripts([{ listen: "test" }]).scripts).toBeUndefined();
  });
});

describe("lowerScripts", () => {
  it("writes non-empty scripts after the events that were kept", () => {
    const other = event("beforeSend", ["x"]);
    expect(lowerScripts({ pre: "a\nb", post: "" }, [other])).toEqual([other, event("prerequest", ["a", "b"])]);
  });

  it("writes nothing for empty scripts", () => {
    expect(lowerScripts({ pre: "", post: " " }, undefined)).toBeUndefined();
    expect(lowerScripts(undefined, [])).toBeUndefined();
  });

  it("is the inverse of liftScripts", () => {
    const events = [event("prerequest", ["let a = 1;", "", "a++;"]), event("test", ["pm.test('x', () => {});"])];
    const { scripts, rest } = liftScripts(events);
    expect(lowerScripts(scripts, rest)).toEqual(events);
  });
});

describe("Postman import and export of scripts", () => {
  it("lifts scripts at every level of the fixture", () => {
    const { collection, warnings } = scripted();
    expect(collection.scripts).toEqual({
      pre: 'pm.variables.set("requestedAt", Date.now());',
      post: 'pm.test("Responds quickly", function () {\n    pm.expect(pm.response.responseTime).to.be.below(2000);\n});',
    });
    expect(collection.postman?.event).toEqual([event("beforeSend", ["// a future Postman hook zman does not know"])]);
    const users = collection.items[0] as FolderItem;
    expect(users.scripts).toEqual({ pre: "pm.request.headers.upsert({ key: 'X-Folder', value: 'users' });", post: "" });
    expect(users.postman).toBeUndefined();
    const create = users.items[0] as RequestItem;
    expect(create.request.scripts.pre).toBe("");
    expect(create.request.scripts.post).toContain('pm.collectionVariables.set("userId", user.id);\n\ntests["Has an id"]');
    const get = users.items[1] as RequestItem;
    expect(get.request.scripts.pre).toContain("require('crypto-js')");
    expect(collection.trusted).toBe(false);
    expect(collection.format).toBe(2);
    expect(warnings[0]).toBe("4 items have pre-request or test scripts. Scripts run only after you trust the collection.");
  });

  it("exports scripts back as Postman events", () => {
    const source = JSON.parse(fixture("scripts.postman_collection.json"));
    const out = exportCollection(scripted().collection) as { event: unknown[]; item: { event?: unknown[]; item: { event?: unknown[] }[] }[] };
    expect(out.event).toEqual([source.event[2], source.event[0], source.event[1]]);
    expect(out.item[0]!.event).toEqual([event("prerequest", [source.item[0].event[0].script.exec])]);
    expect(out.item[0]!.item[1]!.event).toEqual(source.item[0].item[1].event);
    expect(out.item[0]!.item[0]!.event).toEqual([
      event("test", [...source.item[0].item[0].event[0].script.exec, "", ...source.item[0].item[0].event[1].script.exec]),
    ]);
  });

  it("never exports zman's own fields", () => {
    const text = JSON.stringify(exportCollection(scripted().collection));
    expect(text).not.toContain("trusted");
    expect(text).not.toContain('"format"');
  });

  it("round-trips: importing its own export gives the same collection", () => {
    const first = scripted().collection;
    const again = importPostmanJson(JSON.stringify(exportCollection(first))) as CollectionImport;
    expect(stripIds(again.collection)).toEqual(stripIds(first));
  });
});

function oldFormatCollection(): Collection {
  const login = newRequestItem("Login");
  const loose = login as unknown as { request: Record<string, unknown> };
  delete loose.request.scripts;
  login.postman = { event: [event("test", ["pm.environment.set('token', 'x');"])], response: [{ name: "example" }] };
  const folder = newFolder("Auth");
  folder.items.push(login);
  folder.postman = { event: [event("prerequest", "console.log('folder');"), event("beforeSend", ["keep"])] };
  const collection = newCollection("Old");
  delete collection.format;
  delete collection.trusted;
  collection.items.push(folder);
  collection.postman = { event: [event("prerequest", [""])] };
  return JSON.parse(JSON.stringify(collection)) as Collection;
}

describe("migrateCollection", () => {
  it("lifts scripts out of postman.event in collections saved before scripts existed", () => {
    const migrated = migrateCollection(oldFormatCollection());
    expect(migrated.format).toBe(2);
    expect(migrated.trusted).toBeUndefined();
    expect(migrated.scripts).toBeUndefined();
    expect(migrated.postman).toBeUndefined();
    const folder = migrated.items[0] as FolderItem;
    expect(folder.scripts).toEqual({ pre: "console.log('folder');", post: "" });
    expect(folder.postman).toEqual({ event: [event("beforeSend", ["keep"])] });
    const login = folder.items[0] as RequestItem;
    expect(login.request.scripts).toEqual({ pre: "", post: "pm.environment.set('token', 'x');" });
    expect(login.postman).toEqual({ response: [{ name: "example" }] });
  });

  it("changes nothing when run again", () => {
    const once = migrateCollection(oldFormatCollection());
    const snapshot = JSON.stringify(once);
    expect(JSON.stringify(migrateCollection(once))).toBe(snapshot);
  });

  it("leaves current-format events alone and only fills missing request scripts", () => {
    const item = newRequestItem("A");
    item.postman = { event: [event("test", ["not lifted again"])] };
    delete (item as unknown as { request: Record<string, unknown> }).request.scripts;
    const collection = newCollection();
    collection.items.push(item);
    const migrated = migrateCollection(collection);
    const request = (migrated.items[0] as RequestItem).request;
    expect(request.scripts).toEqual({ pre: "", post: "" });
    expect((migrated.items[0] as RequestItem).postman?.event).toHaveLength(1);
  });
});

describe("scriptsOr", () => {
  it("keeps valid scripts, else copies the fallback, else empty", () => {
    const own = { pre: "a", post: "" };
    const fallback = { pre: "", post: "b" };
    expect(scriptsOr(own, fallback)).toBe(own);
    expect(scriptsOr(undefined, fallback)).toEqual(fallback);
    expect(scriptsOr(undefined, fallback)).not.toBe(fallback);
    expect(scriptsOr({ pre: 1 }, undefined)).toEqual({ pre: "", post: "" });
  });
});

describe("cloneCollection", () => {
  it("copies scripts and the trusted flag", () => {
    const collection = newCollection();
    collection.trusted = false;
    collection.scripts = { pre: "p", post: "" };
    collection.items.push(newRequestItem("R", { ...emptyRequest(), scripts: { pre: "", post: "q" } }));
    const copy = cloneCollection(collection);
    expect(copy.trusted).toBe(false);
    expect(copy.scripts).toEqual({ pre: "p", post: "" });
    expect((copy.items[0] as RequestItem).request.scripts).toEqual({ pre: "", post: "q" });
  });
});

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

describe("loading collections saved before scripts existed", () => {
  const storage = new MemoryStorage();
  let persist: typeof import("../src/store/persist");

  beforeAll(async () => {
    (globalThis as { window?: unknown }).window = { addEventListener: () => undefined };
    (globalThis as { localStorage?: unknown }).localStorage = storage;
    persist = await import("../src/store/persist");
  });

  beforeEach(() => storage.clear());

  it("migrates on load and gives open tabs and history the saved request's scripts", async () => {
    const collection = oldFormatCollection();
    const login = (collection.items[0] as FolderItem).items[0] as RequestItem;
    storage.setItem(`zman:collections/${collection.id}`, JSON.stringify(collection));
    const oldDraft = JSON.parse(JSON.stringify(login.request));
    const source = { collectionId: collection.id, requestId: login.id };
    storage.setItem(
      "zman:app/state",
      JSON.stringify({ version: 1, tabs: [{ id: "t1", name: "Login", source, draft: oldDraft, touched: false }], activeTabId: "t1" }),
    );
    storage.setItem(
      "zman:app/history",
      JSON.stringify({ entries: [{ id: "h1", at: "2026-12-01T00:00:00Z", name: "Login", request: oldDraft, resolvedUrl: "", source }, { id: "h2", at: "2026-12-01T00:00:00Z", name: "Scratch", request: oldDraft, resolvedUrl: "" }] }),
    );

    const { state, problems } = await persist.loadAll();
    expect(problems).toEqual([]);
    const loaded = state.collections[0]!;
    const loadedLogin = (loaded.items[0] as FolderItem).items[0] as RequestItem;
    const expected = { pre: "", post: "pm.environment.set('token', 'x');" };
    expect(loadedLogin.request.scripts).toEqual(expected);
    expect(state.tabs[0]!.draft.scripts).toEqual(expected);
    expect(JSON.stringify(state.tabs[0]!.draft)).toBe(JSON.stringify(loadedLogin.request));
    expect(state.history[0]!.request.scripts).toEqual(expected);
    expect(state.history[1]!.request.scripts).toEqual({ pre: "", post: "" });
  });
});
