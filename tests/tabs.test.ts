import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { emptyRequest, kv, newCollection, newRequestItem } from "../src/model/factory";
import type { HistoryEntry, RequestDef } from "../src/model/types";

type Store = typeof import("../src/store/app");

let store: Store;

beforeAll(async () => {
  (globalThis as { window?: unknown }).window = {};
  store = await import("../src/store/app");
});

function savedRequest(): RequestDef {
  return { ...emptyRequest(), url: "https://example.test/users" };
}

function seed() {
  const collection = newCollection("Shop");
  const item = newRequestItem("List users", savedRequest());
  collection.items.push(item);
  const source = { collectionId: collection.id, requestId: item.id };
  store.useApp.setState({
    collections: [collection],
    tabs: [
      { id: "saved", name: "List users", source, draft: savedRequest(), touched: false },
      { id: "scratch", name: "Untitled Request", source: null, draft: emptyRequest(), touched: false },
      { id: "last", name: "Other", source: null, draft: emptyRequest(), touched: false },
    ],
    activeTabId: "saved",
    runtime: {},
    dialog: null,
    toasts: [],
  });
  return { collectionId: collection.id, requestId: item.id };
}

function savedCopy(requestId: string): RequestDef {
  const item = store.useApp.getState().collections[0]?.items.find((i) => i.id === requestId);
  if (item?.type !== "request") throw new Error("the seeded request is gone");
  return item.request;
}

function openTab(id: string) {
  const tab = store.useApp.getState().tabs.find((t) => t.id === id);
  if (!tab) throw new Error(`tab ${id} is not open`);
  return tab;
}

function tabIds(): string[] {
  return store.useApp.getState().tabs.map((t) => t.id);
}

describe("closing tabs", () => {
  let ids: { collectionId: string; requestId: string };
  beforeEach(() => {
    ids = seed();
  });

  it("saves the changes of a tab that has a saved request, then closes it without asking", () => {
    const app = store.useApp.getState();
    app.updateDraft("saved", (draft) => {
      draft.headers.push(kv("X-Trace", "1"));
      draft.method = "POST";
    });
    const draft = structuredClone(openTab("saved").draft);
    expect(store.isTabDirty(store.useApp.getState(), openTab("saved"))).toBe(true);

    app.requestCloseTab("saved");

    expect(tabIds()).toEqual(["scratch", "last"]);
    expect(savedCopy(ids.requestId)).toEqual(draft);
    expect(savedCopy(ids.requestId).method).toBe("POST");
    expect(store.useApp.getState().dialog).toBeNull();
  });

  it("closes a clean tab without rewriting its collection", () => {
    const before = store.useApp.getState().collections[0];

    store.useApp.getState().requestCloseTab("saved");

    expect(tabIds()).toEqual(["scratch", "last"]);
    expect(store.useApp.getState().collections[0]).toBe(before);
  });

  it("closes an edited tab that belongs to no collection and drops its changes", () => {
    const app = store.useApp.getState();
    app.updateDraft("scratch", (draft) => {
      draft.url = "https://example.test/dropped";
    });
    const before = store.useApp.getState().collections;

    app.requestCloseTab("scratch");

    expect(tabIds()).toEqual(["saved", "last"]);
    expect(store.useApp.getState().dialog).toBeNull();
    expect(store.useApp.getState().collections).toBe(before);
  });

  it("activates the neighbour of a closed active tab", () => {
    store.useApp.getState().requestCloseTab("saved");
    expect(store.useApp.getState().activeTabId).toBe("scratch");

    store.useApp.getState().setActiveTab("last");
    store.useApp.getState().requestCloseTab("last");
    expect(store.useApp.getState().activeTabId).toBe("scratch");

    store.useApp.getState().requestCloseTab("scratch");
    expect(store.useApp.getState().activeTabId).toBeNull();
  });

  it("ignores an id that is not open", () => {
    const before = store.useApp.getState();

    before.requestCloseTab("missing");

    expect(store.useApp.getState().tabs).toBe(before.tabs);
    expect(store.useApp.getState().collections).toBe(before.collections);
    expect(store.useApp.getState().dialog).toBeNull();
  });

  it("closes every tab one after another, saving the edited ones", () => {
    const app = store.useApp.getState();
    app.updateDraft("saved", (draft) => {
      draft.url = "https://example.test/v2/users";
    });
    app.updateDraft("scratch", (draft) => {
      draft.url = "https://example.test/dropped";
    });

    for (const id of tabIds()) store.useApp.getState().requestCloseTab(id);

    expect(tabIds()).toEqual([]);
    expect(savedCopy(ids.requestId).url).toBe("https://example.test/v2/users");
    expect(store.useApp.getState().dialog).toBeNull();
  });

  describe("after opening a history entry of a saved request", () => {
    function olderEntry(): HistoryEntry {
      return {
        id: "h1",
        at: "2026-11-01T00:00:00.000Z",
        name: "List users",
        resolvedUrl: "https://example.test/old/users",
        request: { ...emptyRequest(), url: "https://example.test/old/users" },
        source: { ...ids },
      };
    }

    it("leaves the saved request alone when the tab is closed without an edit", () => {
      store.useApp.getState().requestCloseTab("saved");
      store.useApp.getState().openHistory(olderEntry());
      const opened = store.useApp.getState().activeTabId!;
      expect(store.isTabDirty(store.useApp.getState(), openTab(opened))).toBe(true);

      store.useApp.getState().requestCloseTab(opened);

      expect(tabIds()).toEqual(["scratch", "last"]);
      expect(savedCopy(ids.requestId).url).toBe("https://example.test/users");
    });

    it("leaves the saved request alone when the entry replaced an edited open tab", () => {
      store.useApp.getState().updateDraft("saved", (draft) => {
        draft.method = "DELETE";
      });
      store.useApp.getState().openHistory(olderEntry());
      expect(store.useApp.getState().activeTabId).toBe("saved");
      expect(openTab("saved").draft.url).toBe("https://example.test/old/users");

      store.useApp.getState().requestCloseTab("saved");

      expect(savedCopy(ids.requestId)).toEqual(savedRequest());
    });

    it("saves once the history draft has been edited", () => {
      store.useApp.getState().openHistory(olderEntry());
      store.useApp.getState().updateDraft("saved", (draft) => {
        draft.method = "PUT";
      });

      store.useApp.getState().requestCloseTab("saved");

      expect(savedCopy(ids.requestId).url).toBe("https://example.test/old/users");
      expect(savedCopy(ids.requestId).method).toBe("PUT");
    });

    it("still marks an entry with no saved request as unsaved", () => {
      store.useApp.getState().openHistory({ ...olderEntry(), source: undefined });
      const opened = store.useApp.getState().activeTabId!;

      expect(openTab(opened).source).toBeNull();
      expect(store.isTabDirty(store.useApp.getState(), openTab(opened))).toBe(true);
    });
  });
});
