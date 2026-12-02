import { createHmac } from "node:crypto";
import RELEASE_SYNC from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from "quickjs-emscripten-core";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createWorkerExecutor, selfTest, SELF_TEST_JOB, watchdogMs, type WorkerLike } from "../src/script/client";
import { DEFAULT_LIMITS, MAX_LOG_LINES, runJob, type EngineJob, type EngineOutcome } from "../src/script/engine";
import { LIBRARIES } from "../src/script/vendor";
import type { WorkerRequest, WorkerResponse } from "../src/script/worker";

let module: QuickJSWASMModule;

beforeAll(async () => {
  module = await newQuickJSWASMModuleFromVariant(RELEASE_SYNC);
});

const EMIT_RESULT = `__zmanEmit(JSON.stringify(globalThis.result === undefined ? null : globalThis.result));`;

function job(scripts: string[], overrides: Partial<EngineJob> = {}): EngineJob {
  return {
    setup: "",
    scripts: scripts.map((code, index) => ({ name: `Script ${index + 1}`, code })),
    teardown: EMIT_RESULT,
    input: null,
    limits: DEFAULT_LIMITS,
    ...overrides,
  };
}

function run(scripts: string[], overrides: Partial<EngineJob> = {}): EngineOutcome {
  return runJob(module, job(scripts, overrides), LIBRARIES);
}

describe("runJob", () => {
  it("runs scripts in order in one context and returns what the teardown emits", () => {
    const outcome = run(["globalThis.result = [1];", "globalThis.result.push(2);"]);
    expect(outcome.errors).toEqual([]);
    expect(outcome.output).toEqual([1, 2]);
  });

  it("exposes the job input as JSON", () => {
    const outcome = run(["globalThis.result = JSON.parse(__zmanInputJson).name + '!';"], { input: { name: "zman" } });
    expect(outcome.output).toBe("zman!");
  });

  it("keeps running later scripts after one throws, and reports the line inside that script", () => {
    const outcome = run(["globalThis.result = 'a';\n\nthrow new TypeError('boom');", "globalThis.result += 'b';"]);
    expect(outcome.errors).toEqual([{ script: "Script 1", message: "TypeError: boom", line: 3 }]);
    expect(outcome.output).toBe("ab");
  });

  it("reports thrown non-errors", () => {
    const outcome = run(["throw 'plain';"]);
    expect(outcome.errors[0]?.message).toBe("Uncaught plain");
  });

  it("reports a syntax error in a script", () => {
    const outcome = run(["let = ;"]);
    expect(outcome.errors[0]?.script).toBe("Script 1");
    expect(outcome.errors[0]?.message).toMatch(/^SyntaxError/);
  });

  it("stops an endless loop at the time limit and still runs the next job", () => {
    const limits = { ...DEFAULT_LIMITS, timeMs: 200 };
    const started = Date.now();
    const outcome = run(["while (true) {}", "globalThis.result = 'after';"], { limits });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(outcome.errors).toEqual([{ script: "Script 1", message: "Script timed out after 200 ms" }]);
    expect(outcome.output).toBe("after");
    expect(run(["globalThis.result = 42;"]).output).toBe(42);
  });

  it("stops a script that allocates past the memory limit", () => {
    const limits = { ...DEFAULT_LIMITS, memoryBytes: 8 * 1024 * 1024 };
    const outcome = run(["var chunks = []; while (true) chunks.push({ index: chunks.length });"], { limits });
    expect(outcome.errors[0]?.script).toBe("Script 1");
    expect(outcome.errors[0]?.message).toMatch(/out of memory/i);
  });

  it("gives scripts no way to reach the network, the host or timers", () => {
    const names = [
      "fetch",
      "XMLHttpRequest",
      "WebSocket",
      "importScripts",
      "setTimeout",
      "setInterval",
      "__TAURI_INTERNALS__",
      "__TAURI__",
      "require",
      "process",
      "postMessage",
      "window",
      "self",
      "document",
      "navigator",
    ];
    const outcome = run([`globalThis.result = ${JSON.stringify(names)}.map(function (n) { return [n, typeof globalThis[n]]; });`]);
    expect(outcome.output).toEqual(names.map((name) => [name, "undefined"]));
  });

  it("cannot import modules", () => {
    const outcome = run(["globalThis.result = 'before'; import('node:fs').then(function () { globalThis.result = 'imported'; }, function (e) { globalThis.result = 'refused'; });"]);
    expect(outcome.output).not.toBe("imported");
  });

  it("loads chai inside the sandbox", () => {
    const setup = `var chai = __zmanRequireLibrary("chai");`;
    const passing = run(["chai.expect(1).to.equal(1); globalThis.result = 'ok';"], { setup });
    expect(passing.errors).toEqual([]);
    expect(passing.output).toBe("ok");
    const failing = run(["chai.expect(1).to.equal(2);"], { setup });
    expect(failing.errors[0]?.message).toBe("AssertionError: expected 1 to equal 2");
  });

  it("loads crypto-js inside the sandbox with results equal to node's crypto", () => {
    const setup = `var CryptoJS = __zmanRequireLibrary("crypto-js");`;
    const outcome = run(["globalThis.result = CryptoJS.HmacSHA256('message', 'secret').toString();"], { setup });
    expect(outcome.errors).toEqual([]);
    expect(outcome.output).toBe(createHmac("sha256", "secret").update("message").digest("hex"));
  });

  it("refuses unknown libraries", () => {
    const outcome = run(["__zmanRequireLibrary('fs');"]);
    expect(outcome.errors[0]?.message).toBe("Error: require('fs') is not supported in zman");
  });

  it("captures console output with level and script name", () => {
    const outcome = run(["console.log('a', 1, {b: true}); console.warn('w');", "console.error(new Error('e')); console.info(undefined); console.debug('d');"]);
    expect(outcome.logs).toEqual([
      { level: "log", text: 'a 1 {"b":true}', script: "Script 1" },
      { level: "warn", text: "w", script: "Script 1" },
      { level: "error", text: "Error: e", script: "Script 2" },
      { level: "info", text: "undefined", script: "Script 2" },
      { level: "log", text: "d", script: "Script 2" },
    ]);
  });

  it("caps the number of console lines and their length", () => {
    const outcome = run([`for (var i = 0; i < ${MAX_LOG_LINES + 50}; i++) console.log('x'); console.log('y'.repeat(20000));`]);
    expect(outcome.logs).toHaveLength(MAX_LOG_LINES);
    const long = run(["console.log('y'.repeat(20000));"]);
    expect(long.logs[0]?.text.length).toBe(10_001);
  });

  it("calls the begin and end hooks around each script", () => {
    const setup = `var seen = []; function __zmanBegin(name) { seen.push('begin ' + name); } function __zmanEnd(name, ok) { seen.push('end ' + name + ' ' + ok); }`;
    const outcome = run(["1;", "throw new Error('x');"], { setup, teardown: "__zmanEmit(JSON.stringify(seen));" });
    expect(outcome.output).toEqual(["begin Script 1", "end Script 1 true", "begin Script 2", "end Script 2 false"]);
  });

  it("reports a failing setup and runs no scripts", () => {
    const outcome = run(["globalThis.result = 'ran';"], { setup: "throw new Error('bad setup');" });
    expect(outcome.errors).toEqual([{ script: "setup", message: "Error: bad setup" }]);
    expect(outcome.output).toBeUndefined();
  });

  it("ignores output that is not JSON", () => {
    const outcome = run([], { teardown: "__zmanEmit('{not json');" });
    expect(outcome.output).toBeUndefined();
  });

  it("passes the self-test job", () => {
    const outcome = runJob(module, SELF_TEST_JOB, LIBRARIES);
    expect(outcome.errors).toEqual([]);
    expect(outcome.output).toEqual({ ok: true });
  });
});

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  posted: WorkerRequest[] = [];
  terminated = false;

  postMessage(message: WorkerRequest): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  reply(response: WorkerResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<WorkerResponse>);
  }

  answerWithEngine(): void {
    const request = this.posted.at(-1)!;
    this.reply({ id: request.id, outcome: runJob(module, request.job, LIBRARIES) });
  }
}

describe("createWorkerExecutor", () => {
  it("sends one job at a time and resolves each with the worker's outcome", async () => {
    const worker = new FakeWorker();
    const execute = createWorkerExecutor(() => worker);
    const first = execute(job(["globalThis.result = 1;"]));
    const second = execute(job(["globalThis.result = 2;"]));
    expect(worker.posted).toHaveLength(1);
    worker.answerWithEngine();
    await expect(first).resolves.toMatchObject({ output: 1 });
    expect(worker.posted).toHaveLength(2);
    worker.answerWithEngine();
    await expect(second).resolves.toMatchObject({ output: 2 });
  });

  it("rejects with the worker's fatal error", async () => {
    const worker = new FakeWorker();
    const execute = createWorkerExecutor(() => worker);
    const pending = execute(job([]));
    worker.reply({ id: worker.posted[0]!.id, fatal: "wasm blocked" });
    await expect(pending).rejects.toThrow("wasm blocked");
    expect(worker.terminated).toBe(true);
  });

  it("starts a fresh worker after a fatal error", async () => {
    const workers: FakeWorker[] = [];
    const execute = createWorkerExecutor(() => {
      const created = new FakeWorker();
      workers.push(created);
      return created;
    });
    const first = execute(job([]));
    workers[0]!.reply({ id: workers[0]!.posted[0]!.id, fatal: "wasm blocked" });
    await expect(first).rejects.toThrow("wasm blocked");
    const second = execute(job(["globalThis.result = 'ok';"]));
    expect(workers).toHaveLength(2);
    workers[1]!.answerWithEngine();
    await expect(second).resolves.toMatchObject({ output: "ok" });
  });

  it("ignores replies for other job ids", async () => {
    const worker = new FakeWorker();
    const execute = createWorkerExecutor(() => worker);
    const pending = execute(job(["globalThis.result = 'mine';"]));
    worker.reply({ id: 999, fatal: "not mine" });
    worker.answerWithEngine();
    await expect(pending).resolves.toMatchObject({ output: "mine" });
  });

  it("terminates a worker that stops answering, rejects the job and starts a fresh worker for the next one", async () => {
    vi.useFakeTimers();
    try {
      const workers: FakeWorker[] = [];
      const execute = createWorkerExecutor(() => {
        const created = new FakeWorker();
        workers.push(created);
        return created;
      });
      const stuckJob = job(["while (true) {}"]);
      const stuck = execute(stuckJob);
      const next = execute(job(["globalThis.result = 'fresh';"]));
      const stuckResult = expect(stuck).rejects.toThrow(`stopped responding after ${watchdogMs(stuckJob)} ms`);
      await vi.advanceTimersByTimeAsync(watchdogMs(stuckJob));
      await stuckResult;
      expect(workers[0]!.terminated).toBe(true);
      expect(workers).toHaveLength(2);
      workers[1]!.answerWithEngine();
      await expect(next).resolves.toMatchObject({ output: "fresh" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects the running job when the worker fails to start", async () => {
    const worker = new FakeWorker();
    const execute = createWorkerExecutor(() => worker);
    const pending = execute(job([]));
    worker.onerror?.({ message: "CSP blocked the worker" } as ErrorEvent);
    await expect(pending).rejects.toThrow("CSP blocked the worker");
    expect(worker.terminated).toBe(true);
  });

  it("self-test resolves with the elapsed milliseconds through a worker", async () => {
    const worker = new FakeWorker();
    const execute = createWorkerExecutor(() => worker);
    const result = selfTest(execute);
    worker.answerWithEngine();
    await expect(result).resolves.toBeGreaterThanOrEqual(0);
  });
});
