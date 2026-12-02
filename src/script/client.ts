import { DEFAULT_LIMITS, type EngineJob, type EngineOutcome } from "./engine";
import type { WorkerRequest, WorkerResponse } from "./worker";

export interface WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: WorkerRequest): void;
  terminate(): void;
}

export type EngineExecutor = (job: EngineJob) => Promise<EngineOutcome>;

export const WATCHDOG_GRACE_MS = 2000;

export const ENGINE_VERSION = "QuickJS (quickjs-emscripten 0.32.0)";

export function watchdogMs(job: EngineJob): number {
  return (job.scripts.length + 2) * job.limits.timeMs + WATCHDOG_GRACE_MS;
}

interface Pending {
  id: number;
  job: EngineJob;
  resolve(outcome: EngineOutcome): void;
  reject(error: Error): void;
}

export function createWorkerExecutor(createWorker: () => WorkerLike): EngineExecutor {
  let worker: WorkerLike | null = null;
  let nextId = 1;
  let running: (Pending & { timer: ReturnType<typeof setTimeout> }) | null = null;
  const queue: Pending[] = [];

  const discardWorker = () => {
    worker?.terminate();
    worker = null;
  };

  const finish = (settle: (pending: Pending) => void) => {
    if (!running) return;
    clearTimeout(running.timer);
    const done = running;
    running = null;
    settle(done);
    pump();
  };

  const ensureWorker = (): WorkerLike => {
    if (worker) return worker;
    const created = createWorker();
    created.onmessage = (event) => {
      if (!running || event.data.id !== running.id) return;
      const data = event.data;
      if ("fatal" in data) {
        discardWorker();
        finish((pending) => pending.reject(new Error(data.fatal)));
      }
      else finish((pending) => pending.resolve(data.outcome));
    };
    created.onerror = (event) => {
      discardWorker();
      finish((pending) => pending.reject(new Error(event.message || "The script engine failed to start")));
    };
    worker = created;
    return created;
  };

  const pump = () => {
    if (running) return;
    const next = queue.shift();
    if (!next) return;
    const timer = setTimeout(() => {
      discardWorker();
      finish((pending) => pending.reject(new Error(`The script engine stopped responding after ${watchdogMs(pending.job)} ms`)));
    }, watchdogMs(next.job));
    running = { ...next, timer };
    try {
      ensureWorker().postMessage({ id: next.id, job: next.job });
    } catch (error) {
      discardWorker();
      finish((pending) => pending.reject(error instanceof Error ? error : new Error(String(error))));
    }
  };

  return (job) =>
    new Promise<EngineOutcome>((resolve, reject) => {
      queue.push({ id: nextId++, job, resolve, reject });
      pump();
    });
}

function createBrowserWorker(): WorkerLike {
  return new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike;
}

let browserExecutor: EngineExecutor | null = null;

export function browserEngine(): EngineExecutor {
  browserExecutor ??= createWorkerExecutor(createBrowserWorker);
  return browserExecutor;
}

const SELF_TEST_SETUP = `
var chai = __zmanRequireLibrary("chai");
var CryptoJS = __zmanRequireLibrary("crypto-js");
`;

const SELF_TEST_TEARDOWN = `
chai.expect(CryptoJS.HmacSHA256("zman", "key").toString()).to.have.lengthOf(64);
__zmanEmit(JSON.stringify({ ok: true }));
`;

export const SELF_TEST_JOB: EngineJob = {
  setup: SELF_TEST_SETUP,
  scripts: [],
  teardown: SELF_TEST_TEARDOWN,
  input: null,
  limits: DEFAULT_LIMITS,
};

export async function selfTest(execute: EngineExecutor): Promise<number> {
  const started = performance.now();
  const outcome = await execute(SELF_TEST_JOB);
  const firstError = outcome.errors[0];
  if (firstError) throw new Error(firstError.message);
  if ((outcome.output as { ok?: unknown } | undefined)?.ok !== true) throw new Error("The script engine returned no result");
  return Math.round(performance.now() - started);
}
