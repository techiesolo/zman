import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import RELEASE_SYNC from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from "quickjs-emscripten-core";
import { beforeAll, describe, expect, it } from "vitest";
import { importPostmanJson, type CollectionImport } from "../src/lib/postman/import";
import { walk } from "../src/lib/tree";
import type { EngineExecutor } from "../src/script/client";
import { DEFAULT_LIMITS, runJob } from "../src/script/engine";
import { MALFORMED_OUTPUT, MAX_ENTRIES, readOutput, runScriptChain, toRunResult } from "../src/script/run";
import { scanCollection, scanUnsupported } from "../src/script/scan";
import type { ScriptInput, ScriptResponse, ScriptRunResult } from "../src/script/types";
import { LIBRARIES } from "../src/script/vendor";

let module: QuickJSWASMModule;
let execute: EngineExecutor;

beforeAll(async () => {
  module = await newQuickJSWASMModuleFromVariant(RELEASE_SYNC);
  execute = async (job) => runJob(module, job, LIBRARIES);
});

function response(overrides: Partial<ScriptResponse> = {}): ScriptResponse {
  return {
    code: 200,
    status: "OK",
    headers: [["Content-Type", "application/json; charset=utf-8"], ["X-Request-Id", "abc"]],
    responseTime: 120,
    responseSize: 42,
    text: JSON.stringify({ token: "abc", user: { id: 7, roles: ["admin"] } }),
    ...overrides,
  };
}

function input(overrides: Partial<ScriptInput> = {}): ScriptInput {
  return {
    event: "test",
    info: { requestName: "Login", requestId: "req-1", iteration: 0 },
    scopes: [
      { name: "globals", available: true, values: { g: "global" } },
      { name: "collection", available: true, values: { shared: "collection", baseUrl: "https://api.test" } },
      { name: "environment", available: true, values: { shared: "environment", secret: "s3cret" } },
    ],
    local: {},
    request: {
      method: "POST",
      url: "https://api.test/login",
      headers: [["Content-Type", "application/json"]],
      body: { mode: "raw", raw: '{"user":"ada"}' },
    },
    response: response(),
    ...overrides,
  };
}

function pre(overrides: Partial<ScriptInput> = {}): ScriptInput {
  const { response: _, ...rest } = input(overrides);
  return { ...rest, event: "prerequest" };
}

function run(scripts: string[], scriptInput: ScriptInput = input()): Promise<ScriptRunResult> {
  return runScriptChain(
    execute,
    scripts.map((code, index) => ({ name: `Script ${index + 1}`, code })),
    scriptInput,
  );
}

describe("pm.test and pm.expect", () => {
  it("records passing and failing tests with chai messages", async () => {
    const result = await run([
      'pm.test("passes", function () { pm.expect(1).to.equal(1); });',
      'pm.test("fails", () => { pm.expect({ a: 1 }).to.eql({ a: 2 }); });',
      'pm.test("throws", () => { throw new TypeError("nope"); });',
    ]);
    expect(result.errors).toEqual([]);
    expect(result.tests).toEqual([
      { name: "passes", passed: true, script: "Script 1" },
      { name: "fails", passed: false, error: "AssertionError: expected { a: 1 } to deeply equal { a: 2 }", script: "Script 2" },
      { name: "throws", passed: false, error: "TypeError: nope", script: "Script 3" },
    ]);
  });

  it("records skipped tests and refuses async tests", async () => {
    const result = await run(['pm.test.skip("later");', 'pm.test("async", async () => {});']);
    expect(result.tests).toEqual([
      { name: "later", passed: true, skipped: true, script: "Script 1" },
      { name: "async", passed: false, error: "async tests are not supported in zman", script: "Script 2" },
    ]);
  });

  it("supports expect.fail and does not expose chai as a global", async () => {
    const result = await run(['pm.test("f", () => pm.expect.fail("forced"));', 'pm.test("g", () => pm.expect(typeof chai).to.equal("undefined"));']);
    expect(result.tests.map((t) => [t.passed, t.error])).toEqual([
      [false, "AssertionError: forced"],
      [true, undefined],
    ]);
  });

  it("keeps running scripts after a script error and reports it", async () => {
    const result = await run(["undefinedFunction();", 'pm.test("after", () => {});']);
    expect(result.errors).toEqual([{ script: "Script 1", message: "ReferenceError: 'undefinedFunction' is not defined", line: 1 }]);
    expect(result.tests).toHaveLength(1);
  });
});

describe("variables", () => {
  it("records writes in order, as strings, and shows them to later scripts", async () => {
    const result = await run([
      'pm.environment.set("token", pm.response.json().token); pm.collectionVariables.set("n", 5); pm.globals.set("obj", { a: 1 });',
      'pm.test("sees it", () => pm.expect(pm.environment.get("token")).to.equal("abc"));',
      'pm.environment.unset("secret"); pm.globals.clear();',
    ]);
    expect(result.errors).toEqual([]);
    expect(result.tests[0]?.passed).toBe(true);
    expect(result.varOps).toEqual([
      { scope: "environment", op: "set", key: "token", value: "abc" },
      { scope: "collection", op: "set", key: "n", value: "5" },
      { scope: "globals", op: "set", key: "obj", value: '{"a":1}' },
      { scope: "environment", op: "unset", key: "secret" },
      { scope: "globals", op: "clear" },
    ]);
  });

  it("resolves pm.variables from local, then environment, collection and globals", async () => {
    const result = await run([
      `pm.test("order", () => {
        pm.expect(pm.variables.get("shared")).to.equal("environment");
        pm.expect(pm.variables.get("baseUrl")).to.equal("https://api.test");
        pm.expect(pm.variables.get("g")).to.equal("global");
        pm.variables.set("shared", "local");
        pm.expect(pm.variables.get("shared")).to.equal("local");
        pm.expect(pm.variables.has("missing")).to.equal(false);
        pm.expect(pm.variables.replaceIn("{{baseUrl}}/x/{{ missing }}")).to.equal("https://api.test/x/{{ missing }}");
        pm.expect(pm.variables.toObject()).to.include({ shared: "local", g: "global", secret: "s3cret" });
      });`,
    ]);
    expect(result.tests[0]).toMatchObject({ passed: true });
    expect(result.local).toEqual({ shared: "local" });
    expect(result.varOps).toEqual([]);
  });

  it("passes the local layer in and out", async () => {
    const result = await run(['pm.test("in", () => pm.expect(pm.variables.get("from")).to.equal("pre"));'], input({ local: { from: "pre" } }));
    expect(result.tests[0]?.passed).toBe(true);
    expect(result.local).toEqual({ from: "pre" });
  });

  it("refuses writes to a scope that is not available, and reads nothing from it", async () => {
    const scopes = input().scopes.map((s) => (s.name === "environment" || s.name === "collection" ? { ...s, available: false } : s));
    const result = await run(
      ['pm.test("reads", () => { pm.expect(pm.environment.get("secret")).to.equal(undefined); pm.expect(pm.variables.get("shared")).to.equal(undefined); });', 'pm.environment.set("a", "b");', 'pm.collectionVariables.set("a", "b");'],
      input({ scopes }),
    );
    expect(result.tests[0]?.passed).toBe(true);
    expect(result.errors.map((e) => e.message)).toEqual(["Error: No active environment", "Error: Request is not in a collection"]);
    expect(result.varOps).toEqual([]);
  });
});

describe("pm.response", () => {
  it("exposes status, headers, timing and body", async () => {
    const result = await run([
      `pm.test("fields", () => {
        pm.expect(pm.response.code).to.equal(200);
        pm.expect(pm.response.status).to.equal("OK");
        pm.expect(pm.response.responseTime).to.equal(120);
        pm.expect(pm.response.responseSize).to.equal(42);
        pm.expect(pm.response.headers.get("content-type")).to.equal("application/json; charset=utf-8");
        pm.expect(pm.response.headers.has("X-REQUEST-ID")).to.equal(true);
        pm.expect(pm.response.headers.toObject()["X-Request-Id"]).to.equal("abc");
        pm.expect(pm.response.json().user.roles).to.eql(["admin"]);
        pm.expect(pm.response.text()).to.contain("token");
      });`,
    ]);
    expect(result.tests[0]).toEqual({ name: "fields", passed: true, script: "Script 1" });
  });

  it("supports the pm.response.to assertions", async () => {
    const result = await run([
      `pm.test("ok", () => {
        pm.response.to.have.status(200);
        pm.response.to.have.status("OK");
        pm.response.to.have.header("x-request-id");
        pm.response.to.have.header("X-Request-Id", "abc");
        pm.response.to.have.body();
        pm.response.to.have.body(/token/);
        pm.response.to.have.jsonBody();
        pm.response.to.have.jsonBody("user.roles[0]");
        pm.response.to.have.jsonBody("user.id", 7);
        pm.response.to.be.ok;
        pm.response.to.be.success;
        pm.response.to.be.json;
        pm.response.to.not.be.error;
        pm.response.to.not.have.header("X-Missing");
      });`,
      'pm.test("status", () => pm.response.to.have.status(201));',
      'pm.test("header", () => pm.response.to.have.header("X-Request-Id", "zzz"));',
      'pm.test("path", () => pm.response.to.have.jsonBody("user.name"));',
      'pm.test("client", () => pm.response.to.be.clientError);',
    ]);
    expect(result.errors).toEqual([]);
    expect(result.tests.map((t) => [t.name, t.passed, t.error])).toEqual([
      ["ok", true, undefined],
      ["status", false, "AssertionError: expected response to have status code 201 but got 200"],
      ["header", false, "AssertionError: expected 'X-Request-Id' response header to be 'zzz' but got 'abc'"],
      ["path", false, "AssertionError: expected response body json to have path 'user.name'"],
      ["client", false, "AssertionError: expected response code to be 4XX but found 200"],
    ]);
  });

  it("reports non-JSON and binary bodies clearly", async () => {
    const html = await run(['pm.test("json", () => pm.response.json());', 'pm.test("isJson", () => pm.response.to.be.json);'], input({ response: response({ text: "<html>", headers: [["Content-Type", "text/html"]] }) }));
    expect(html.tests.map((t) => t.error)).toEqual(["Response is not valid JSON", "AssertionError: expected response to be json"]);
    const binary = await run(['pm.test("text", () => pm.response.text());', "globalThis.r = responseBody;", 'pm.test("legacy", () => pm.expect(responseBody).to.equal(""));'], input({ response: response({ text: null }) }));
    expect(binary.tests.map((t) => [t.passed, t.error])).toEqual([
      [false, "The response body is binary or too large to read in a script"],
      [true, undefined],
    ]);
  });

  it("is not available in pre-request scripts", async () => {
    const result = await run(["pm.response.code;"], pre());
    expect(result.errors[0]?.message).toBe("Error: pm.response is only available in post-response scripts");
  });

  it("cannot change response headers", async () => {
    const result = await run(['pm.response.headers.add({ key: "a", value: "b" });']);
    expect(result.errors[0]?.message).toBe("Error: Response headers cannot be changed");
  });
});

describe("pm.request", () => {
  it("can be read in both events", async () => {
    const result = await run([
      `pm.test("read", () => {
        pm.expect(pm.request.method).to.equal("POST");
        pm.expect(pm.request.url.toString()).to.equal("https://api.test/login");
        pm.expect(pm.request.headers.get("content-type")).to.equal("application/json");
        pm.expect(pm.request.body.mode).to.equal("raw");
        pm.expect(pm.request.body.raw).to.equal('{"user":"ada"}');
        pm.expect(request.method).to.equal("POST");
        pm.expect(request.headers["Content-Type"]).to.equal("application/json");
      });`,
    ]);
    expect(result.tests[0]?.passed).toBe(true);
    expect(result.request).toBeUndefined();
  });

  it("returns the edited request from pre-request scripts", async () => {
    const result = await run(
      [
        'pm.request.headers.add({ key: "X-One", value: 1 }); pm.request.headers.upsert({ key: "content-type", value: "text/plain" });',
        'pm.request.headers.remove("x-one"); pm.request.headers.add("X-Two: 2"); pm.request.method = "put"; pm.request.url = "https://api.test/v2"; pm.request.body.raw = "changed";',
      ],
      pre(),
    );
    expect(result.errors).toEqual([]);
    expect(result.request).toEqual({
      method: "PUT",
      url: "https://api.test/v2",
      headers: [["content-type", "text/plain"], ["X-Two", "2"]],
      body: { mode: "raw", raw: "changed" },
    });
  });

  it("returns no request when a pre-request script only reads it", async () => {
    const result = await run(["pm.request.headers.get('a');"], pre());
    expect(result.request).toBeUndefined();
  });

  it("refuses changes in post-response scripts and to non-raw bodies", async () => {
    const post = await run(['pm.request.headers.add({ key: "a", value: "b" });']);
    expect(post.errors[0]?.message).toBe("Error: pm.request can only be changed in pre-request scripts");
    const formInput = pre();
    formInput.request = { ...formInput.request, body: { mode: "formdata" } };
    const form = await run(['pm.request.body.raw = "x";'], formInput);
    expect(form.errors[0]?.message).toBe("Error: Only raw bodies can be changed from a script");
  });
});

describe("info, require and encoding", () => {
  it("describes the running script", async () => {
    const result = await run(['pm.test("info", () => pm.expect(pm.info).to.eql({ eventName: "prerequest", requestName: "Login", requestId: "req-1", iteration: 0 }));'], pre());
    expect(result.tests[0]?.passed).toBe(true);
  });

  it("loads crypto-js through require and the CryptoJS global", async () => {
    const result = await run(
      [
        'var CryptoJS = require("crypto-js"); pm.environment.set("sig", CryptoJS.HmacSHA256("payload", pm.environment.get("secret")).toString());',
        'pm.globals.set("md5", CryptoJS.MD5("x").toString());',
      ],
      pre(),
    );
    expect(result.errors).toEqual([]);
    expect(result.varOps).toEqual([
      { scope: "environment", op: "set", key: "sig", value: createHmac("sha256", "s3cret").update("payload").digest("hex") },
      { scope: "globals", op: "set", key: "md5", value: "9dd4e461268c8034f5c8564e155c67a6" },
    ]);
  });

  it("refuses other modules", async () => {
    const result = await run(['require("lodash");', 'require("fs");', "_.get({}, 'a');"]);
    expect(result.errors.map((e) => e.message)).toEqual([
      "Error: require('lodash') is not supported in zman",
      "Error: require('fs') is not supported in zman",
      "Error: lodash (_) is not supported in zman",
    ]);
  });

  it("encodes and decodes base64 like the browser", async () => {
    const result = await run([
      `pm.test("b64", () => {
        pm.expect(btoa("user:pass")).to.equal("${Buffer.from("user:pass").toString("base64")}");
        pm.expect(btoa("ab")).to.equal("YWI=");
        pm.expect(atob("YWI=")).to.equal("ab");
        pm.expect(atob(btoa("any \\u00ff text"))).to.equal("any \\u00ff text");
      });`,
      'pm.test("latin1", () => btoa("\\u0100"));',
      'pm.test("invalid", () => atob("@@@"));',
    ]);
    expect(result.tests.map((t) => [t.passed, t.error])).toEqual([
      [true, undefined],
      [false, "btoa: the string contains characters outside of Latin1"],
      [false, "atob: the string is not valid base64"],
    ]);
  });
});

describe("legacy API", () => {
  it("turns the tests object into results per script", async () => {
    const result = await run(['tests["status is 200"] = responseCode.code === 200; tests["has token"] = responseBody.has("token") && JSON.parse(responseBody).token === "abc";', 'tests["fails"] = false;']);
    expect(result.tests).toEqual([
      { name: "status is 200", passed: true, script: "Script 1" },
      { name: "has token", passed: true, script: "Script 1" },
      { name: "fails", passed: false, error: "Test failed", script: "Script 2" },
    ]);
  });

  it("supports the postman object and legacy globals", async () => {
    const result = await run([
      'postman.setEnvironmentVariable("a", "1"); postman.setGlobalVariable("b", 2); postman.clearEnvironmentVariable("secret");',
      'tests["reads"] = postman.getEnvironmentVariable("a") === "1" && postman.getGlobalVariable("b") === "2" && environment.a === "1" && globals.b === "2";',
      'tests["headers"] = responseHeaders["X-Request-Id"] === "abc" && postman.getResponseHeader("x-request-id") === "abc" && responseTime === 120 && iteration === 0;',
    ]);
    expect(result.errors).toEqual([]);
    expect(result.tests.map((t) => [t.name, t.passed])).toEqual([
      ["reads", true],
      ["headers", true],
    ]);
    expect(result.varOps).toEqual([
      { scope: "environment", op: "set", key: "a", value: "1" },
      { scope: "globals", op: "set", key: "b", value: "2" },
      { scope: "environment", op: "unset", key: "secret" },
    ]);
  });
});

describe("unsupported APIs", () => {
  it("throw a clear error", async () => {
    const result = await run([
      "pm.sendRequest('https://x', () => {});",
      "pm.execution.setNextRequest('a');",
      "postman.setNextRequest('a');",
      "pm.visualizer.set('<b></b>');",
      "pm.cookies.get('a');",
      "pm.vault.get('a');",
      "pm.execution.skipRequest();",
    ]);
    expect(result.errors.map((e) => e.message)).toEqual([
      "Error: pm.sendRequest is not supported in zman",
      "Error: pm.execution.setNextRequest is not supported in zman",
      "Error: postman.setNextRequest is not supported in zman",
      "Error: pm.visualizer is not supported in zman",
      "Error: pm.cookies is not supported in zman",
      "Error: pm.vault is not supported in zman",
      "Error: pm.execution.skipRequest is not supported in zman",
    ]);
  });

  it("iteration data reads as empty", async () => {
    const result = await run(['pm.test("iter", () => { pm.expect(pm.iterationData.get("x")).to.equal(undefined); pm.expect(pm.iterationData.toObject()).to.eql({}); });']);
    expect(result.tests[0]?.passed).toBe(true);
  });
});

describe("scanUnsupported", () => {
  it("lists unsupported APIs and modules", () => {
    const code = [
      "pm.sendRequest(url, cb);",
      "postman.setNextRequest(null);",
      "const m = require('moment'); const c = require(\"crypto-js\");",
      "const x = _.get(a, 'b'); const y = obj._.thing; const my_.z = 1;",
      "pm.cookies.jar();",
    ].join("\n");
    expect(scanUnsupported(code)).toEqual(["lodash (_)", "pm.cookies", "pm.sendRequest", "postman.setNextRequest", "require('moment')"]);
  });

  it("scans every script of a collection", () => {
    const imported = importPostmanJson(readFileSync(new URL("./fixtures/scripts.postman_collection.json", import.meta.url), "utf8")) as CollectionImport;
    expect(scanCollection(imported.collection)).toEqual([]);
    imported.collection.scripts = { pre: "pm.sendRequest('x');", post: "" };
    walk(imported.collection.items, (item) => {
      if (item.type === "request") item.request.scripts.post += "\nrequire('uuid');";
    });
    expect(scanCollection(imported.collection)).toEqual(["pm.sendRequest", "require('uuid')"]);
  });

  it("finds nothing in supported scripts", () => {
    expect(scanUnsupported('pm.test("a", () => pm.expect(require("chai")).to.be.ok);')).toEqual([]);
  });
});

describe("limits inside the sandbox", () => {
  it("refuses an oversized value at the call site and keeps everything else", async () => {
    const result = await run([
      'pm.environment.set("token", "abc");\npm.environment.set("lastBody", "x".repeat(1024 * 1024 + 1));',
      'pm.test("still counted", () => {}); pm.variables.set("big", "y".repeat(1024 * 1024 + 1));',
    ]);
    expect(result.errors.map((e) => e.message)).toEqual([
      "Error: The value for 'lastBody' is larger than 1 MB and was not saved",
      "Error: The value for 'big' is larger than 1 MB and was not saved",
    ]);
    expect(result.varOps).toEqual([{ scope: "environment", op: "set", key: "token", value: "abc" }]);
    expect(result.tests.map((t) => t.name)).toEqual(["still counted"]);
  });

  it("stops recording after the test limit and shortens long names", async () => {
    const result = await run([`pm.test("n".repeat(5000), () => {}); for (var i = 0; i < ${MAX_ENTRIES + 5}; i++) pm.test("t" + i, () => {});`]);
    expect(result.tests).toHaveLength(MAX_ENTRIES);
    expect(result.tests[0]!.name).toHaveLength(1001);
    expect(result.errors[0]?.message).toBe(`Error: A send can record at most ${MAX_ENTRIES} tests`);
  });

  it("stops after the variable change limit", async () => {
    const result = await run([`for (var i = 0; i < ${MAX_ENTRIES + 1}; i++) pm.globals.set("k" + i, i);`]);
    expect(result.varOps).toHaveLength(MAX_ENTRIES);
    expect(result.errors[0]?.message).toBe(`Error: Scripts can change at most ${MAX_ENTRIES} variables per send`);
  });
});

describe("output validation", () => {
  const base = { varOps: [], local: {}, tests: [] };

  it("accepts well-formed output", () => {
    expect(readOutput(base)).toEqual(base);
  });

  it("rejects malformed or oversized output", () => {
    expect(readOutput(null)).toBeNull();
    expect(readOutput({ ...base, varOps: [{ scope: "secrets", op: "set", key: "a", value: "b" }] })).toBeNull();
    expect(readOutput({ ...base, varOps: [{ scope: "globals", op: "set", key: "a", value: 1 }] })).toBeNull();
    expect(readOutput({ ...base, varOps: [{ scope: "globals", op: "drop", key: "a" }] })).toBeNull();
    expect(readOutput({ ...base, local: { a: 1 } })).toBeNull();
    expect(readOutput({ ...base, tests: [{ name: "a", passed: "yes", script: "s" }] })).toBeNull();
    expect(readOutput({ ...base, request: { method: "GET", url: "u", headers: [["a"]], body: { mode: "raw" } } })).toBeNull();
    expect(readOutput({ ...base, request: { method: "GET", url: "u", headers: [], body: { mode: "binary", path: "/etc/passwd" } } })).toEqual({
      ...base,
      request: { method: "GET", url: "u", headers: [], body: { mode: "binary", path: "/etc/passwd" } },
    });
    const tooMany = Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => ({ scope: "globals", op: "unset", key: `k${i}` }));
    expect(readOutput({ ...base, varOps: tooMany })).toBeNull();
    expect(readOutput({ ...base, varOps: [{ scope: "globals", op: "set", key: "a", value: "x".repeat(1024 * 1024 + 1) }] })).toBeNull();
  });

  it("turns missing output into an engine error and keeps the local layer", () => {
    const result = toRunResult({ logs: [], errors: [], output: undefined }, input({ local: { a: "1" } }));
    expect(result).toEqual({ varOps: [], local: { a: "1" }, tests: [], logs: [], errors: [{ script: "engine", message: MALFORMED_OUTPUT }] });
  });

  it("does not let a script forge the output", async () => {
    const result = await run(['__zmanEmit(JSON.stringify({ varOps: "nope" })); throw new Error("stop");']);
    expect(result.errors[0]?.message).toBe("Error: stop");
    expect(result.varOps).toEqual([]);
  });
});

describe("chains", () => {
  it("runs collection, folder and request scripts in order sharing variables", async () => {
    const result = await runScriptChain(
      execute,
      [
        { name: "Collection: Shop", code: 'pm.environment.set("step", "collection");' },
        { name: "Folder: Auth", code: 'pm.environment.set("step", pm.environment.get("step") + ">folder");' },
        { name: "Request: Login", code: 'pm.test("order", () => pm.expect(pm.environment.get("step")).to.equal("collection>folder"));' },
      ],
      input(),
      DEFAULT_LIMITS,
    );
    expect(result.tests).toEqual([{ name: "order", passed: true, script: "Request: Login" }]);
    expect(result.varOps.map((op) => (op.op === "set" ? op.value : ""))).toEqual(["collection", "collection>folder"]);
  });

  it("runs the shop-api Login script against a login response", async () => {
    const imported = importPostmanJson(readFileSync(new URL("./fixtures/shop-api.postman_collection.json", import.meta.url), "utf8")) as CollectionImport;
    let code = "";
    walk(imported.collection.items, (item) => {
      if (item.type === "request" && item.name === "Login") code = item.request.scripts.post;
    });
    const result = await run([code], input({ response: response({ text: '{"token":"abc"}' }) }));
    expect(result.errors).toEqual([]);
    expect(result.varOps).toEqual([{ scope: "environment", op: "set", key: "token", value: "abc" }]);
  });

  it("runs every script of the fixtures without unsupported-API errors", async () => {
    for (const name of ["shop-api.postman_collection.json", "scripts.postman_collection.json"]) {
      const imported = importPostmanJson(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as CollectionImport;
      const sources: { pre: string[]; post: string[] } = { pre: [], post: [] };
      const add = (scripts: { pre: string; post: string } | undefined) => {
        if (scripts?.pre) sources.pre.push(scripts.pre);
        if (scripts?.post) sources.post.push(scripts.post);
      };
      add(imported.collection.scripts);
      walk(imported.collection.items, (item) => add(item.type === "folder" ? item.scripts : item.request.scripts));
      const preResult = await run(sources.pre, pre());
      const postResult = await run(sources.post, input({ response: response({ code: 201, text: '{"id":"7","token":"t"}' }) }));
      const messages = [...preResult.errors, ...postResult.errors].map((e) => e.message);
      expect(messages.filter((m) => /not supported/.test(m))).toEqual([]);
      expect(messages).toEqual([]);
    }
  });

  it("measures a warm run of a short test script", async () => {
    const script = ['pm.test("status", () => pm.response.to.have.status(200));', 'const body = pm.response.json();', 'pm.environment.set("token", body.token);'].join("\n");
    await run([script]);
    const started = performance.now();
    const rounds = 5;
    for (let i = 0; i < rounds; i++) await run([script]);
    const ms = (performance.now() - started) / rounds;
    console.info(`warm pm test script: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(250);
  });
});
