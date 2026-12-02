import { describe, expect, it } from "vitest";
import { collectionScope, environmentScope, GLOBALS_SCOPE } from "../src/lib/localValues";
import { emptyRequest, kv, newCollection, newEnvironment, newFolder } from "../src/model/factory";
import type { HttpRequestSpec, HttpResponseData, LocalValues, RequestDef } from "../src/model/types";
import {
  applyRequestEdits,
  collectScripts,
  draftToScriptRequest,
  isChainEmpty,
  scriptScopes,
  specToScriptRequest,
  toScriptResponse,
} from "../src/script/chain";

function requestWith(overrides: Partial<RequestDef> = {}): RequestDef {
  return { ...emptyRequest(), method: "post", url: "{{base}}/users?x=1", ...overrides };
}

describe("collectScripts", () => {
  it("orders collection, folders from outer to inner, then the request, and skips empty scripts", () => {
    const collection = { ...newCollection("Shop"), scripts: { pre: "c-pre", post: "  " } };
    const outer = { ...newFolder("Outer"), scripts: { pre: "", post: "o-post" } };
    const inner = newFolder("Inner");
    const request = requestWith({ scripts: { pre: "r-pre", post: "r-post" } });
    expect(collectScripts(collection, [outer, inner], request, "Create")).toEqual({
      pre: [
        { name: "Collection: Shop", code: "c-pre" },
        { name: "Request: Create", code: "r-pre" },
      ],
      post: [
        { name: "Folder: Outer", code: "o-post" },
        { name: "Request: Create", code: "r-post" },
      ],
    });
  });

  it("works for a request outside any collection and reports empty chains", () => {
    const chain = collectScripts(undefined, [], requestWith(), "Scratch");
    expect(chain).toEqual({ pre: [], post: [] });
    expect(isChainEmpty(chain)).toBe(true);
    expect(isChainEmpty(collectScripts(undefined, [], requestWith({ scripts: { pre: "", post: "x" } }), "S"))).toBe(false);
  });
});

describe("scriptScopes", () => {
  it("gives each scope its enabled variables with current values applied", () => {
    const g = kv("g", "shared");
    const off = kv("off", "x", false);
    const c = kv("c", "collection");
    const e = kv("e", "env");
    const collection = { ...newCollection(), variables: [c, off] };
    const environment = { ...newEnvironment(), variables: [e] };
    const local: LocalValues = {
      version: 1,
      values: { [GLOBALS_SCOPE]: { [g.id]: "mine" }, [collectionScope(collection.id)]: { [off.id]: "ignored" }, [environmentScope(environment.id)]: { [e.id]: "" } },
    };
    expect(scriptScopes([g], collection, environment, local)).toEqual([
      { name: "globals", available: true, values: { g: "mine" } },
      { name: "collection", available: true, values: { c: "collection" } },
      { name: "environment", available: true, values: { e: "" } },
    ]);
  });

  it("marks missing collection and environment as unavailable", () => {
    expect(scriptScopes([], undefined, undefined, { version: 1, values: {} }).map((s) => [s.name, s.available])).toEqual([
      ["globals", true],
      ["collection", false],
      ["environment", false],
    ]);
  });
});

describe("script request and response views", () => {
  it("shows the draft with enabled headers and the raw body only for raw mode", () => {
    const request = requestWith({ headers: [kv("A", "1"), kv("B", "2", false), kv(" ", "blank")] });
    request.body.mode = "raw";
    request.body.raw = "{{payload}}";
    expect(draftToScriptRequest(request)).toEqual({
      method: "POST",
      url: "{{base}}/users?x=1",
      headers: [["A", "1"]],
      body: { mode: "raw", raw: "{{payload}}" },
    });
    request.body.mode = "formdata";
    expect(draftToScriptRequest(request).body).toEqual({ mode: "formdata" });
  });

  it("shows the sent request after variables were resolved", () => {
    const request = requestWith();
    request.body.mode = "raw";
    const spec: HttpRequestSpec = {
      method: "POST",
      url: "https://api.test/users?x=1",
      headers: [["Content-Type", "application/json"]],
      body: { kind: "raw", text: '{"a":1}' },
      options: { timeoutMs: 0, followRedirects: true, verifySsl: true, proxy: { mode: "system" } },
    };
    expect(specToScriptRequest(spec, request)).toEqual({
      method: "POST",
      url: "https://api.test/users?x=1",
      headers: [["Content-Type", "application/json"]],
      body: { mode: "raw", raw: '{"a":1}' },
    });
  });

  it("passes text bodies up to the cap and hides binary or larger ones", () => {
    const response: HttpResponseData = {
      status: 201,
      statusText: "Created",
      httpVersion: "HTTP/1.1",
      headers: [["X", "1"]],
      body: { kind: "text", text: "hello" },
      sizeBytes: 5,
      timeMs: 9,
      finalUrl: "https://api.test",
    };
    expect(toScriptResponse(response)).toEqual({ code: 201, status: "Created", headers: [["X", "1"]], responseTime: 9, responseSize: 5, text: "hello" });
    expect(toScriptResponse(response, 4).text).toBeNull();
    expect(toScriptResponse({ ...response, body: { kind: "base64", data: "AAE=" } }).text).toBeNull();
  });
});

describe("applyRequestEdits", () => {
  it("applies method, url, headers and a raw body without touching the original", () => {
    const request = requestWith({ headers: [kv("Old", "1"), kv("Off", "2", false)] });
    request.body.mode = "raw";
    request.body.raw = "before";
    const snapshot = JSON.stringify(request);
    const next = applyRequestEdits(request, { method: "PUT", url: "https://x", headers: [["New", "2"]], body: { mode: "raw", raw: "after" } });
    expect(JSON.stringify(request)).toBe(snapshot);
    expect(next.method).toBe("PUT");
    expect(next.url).toBe("https://x");
    expect(next.headers.map((h) => [h.key, h.value, h.enabled])).toEqual([["New", "2", true]]);
    expect(next.body.raw).toBe("after");
  });

  it("never changes form-data or binary bodies, so a script cannot pick files to upload", () => {
    const request = requestWith();
    request.body.mode = "binary";
    request.body.binaryPath = "/home/me/photo.png";
    const next = applyRequestEdits(request, { method: "POST", url: "u", headers: [], body: { mode: "raw", raw: "x" } });
    expect(next.body.mode).toBe("binary");
    expect(next.body.binaryPath).toBe("/home/me/photo.png");
    expect(next.body.raw).toBe("");
  });
});
