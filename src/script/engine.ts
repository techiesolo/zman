import { shouldInterruptAfterDeadline, type QuickJSContext, type QuickJSHandle, type QuickJSWASMModule } from "quickjs-emscripten-core";

export interface EngineLimits {
  timeMs: number;
  memoryBytes: number;
  stackBytes: number;
}

export const DEFAULT_LIMITS: EngineLimits = {
  timeMs: 5000,
  memoryBytes: 64 * 1024 * 1024,
  stackBytes: 1024 * 1024,
};

export interface ScriptSource {
  name: string;
  code: string;
}

export interface EngineJob {
  setup: string;
  scripts: ScriptSource[];
  teardown: string;
  input: unknown;
  limits: EngineLimits;
}

export type LogLevel = "log" | "info" | "warn" | "error";

export interface LogLine {
  level: LogLevel;
  text: string;
  script: string;
}

export interface ScriptError {
  script: string;
  message: string;
  line?: number;
}

export interface EngineOutcome {
  logs: LogLine[];
  errors: ScriptError[];
  output: unknown;
}

export type Libraries = Readonly<Record<string, string>>;

export const MAX_LOG_LINES = 1000;
export const MAX_LOG_TEXT = 10_000;
const LOG_LEVELS: readonly LogLevel[] = ["log", "info", "warn", "error"];

const BASE_PRELUDE = `
var __zmanLibraryCache = {};
function __zmanRequireLibrary(name) {
  if (Object.prototype.hasOwnProperty.call(__zmanLibraryCache, name)) return __zmanLibraryCache[name];
  var source = __zmanLibrarySource(String(name));
  if (typeof source !== "string") throw new Error("require('" + name + "') is not supported in zman");
  var module = { exports: {} };
  new Function("module", "exports", source)(module, module.exports);
  __zmanLibraryCache[name] = module.exports;
  return module.exports;
}
function __zmanFormat(value) {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.name + ": " + value.message;
  if (value === undefined) return "undefined";
  if (typeof value === "function") return "[Function " + (value.name || "anonymous") + "]";
  try {
    var json = JSON.stringify(value);
    return json === undefined ? String(value) : json;
  } catch (e) {
    return String(value);
  }
}
var console = {};
["log", "info", "warn", "error", "debug"].forEach(function (level) {
  console[level] = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) parts.push(__zmanFormat(arguments[i]));
    __zmanLog(level === "debug" ? "log" : level, parts.join(" "));
  };
});
`;

const WRAPPER_LINES_BEFORE = 1;

function scriptFileName(index: number): string {
  return `script-${index}.js`;
}

function wrapScript(code: string): string {
  return `(function () {\n${code}\n})();`;
}

function lineFromStack(stack: unknown, fileName: string): number | undefined {
  if (typeof stack !== "string") return undefined;
  const escaped = fileName.replace(/[.]/g, "\\.");
  const match = new RegExp(`${escaped}:(\\d+)`).exec(stack);
  if (!match) return undefined;
  const line = Number(match[1]) - WRAPPER_LINES_BEFORE;
  return line >= 1 ? line : undefined;
}

interface DumpedError {
  name?: unknown;
  message?: unknown;
  stack?: unknown;
}

function describeError(dumped: unknown, limits: EngineLimits, timedOut: boolean): { message: string; stack?: unknown } {
  if (timedOut) return { message: `Script timed out after ${limits.timeMs} ms` };
  if (dumped && typeof dumped === "object") {
    const error = dumped as DumpedError;
    const name = typeof error.name === "string" ? error.name : "Error";
    const message = typeof error.message === "string" ? error.message : String(dumped);
    if (/out of memory/i.test(message)) return { message: "Script ran out of memory", stack: error.stack };
    return { message: `${name}: ${message}`, stack: error.stack };
  }
  return { message: `Uncaught ${String(dumped)}` };
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

interface Evaluation {
  ok: boolean;
  message?: string;
  line?: number;
}

function evaluate(context: QuickJSContext, code: string, fileName: string, limits: EngineLimits): Evaluation {
  let timedOut = false;
  const deadlineCheck = shouldInterruptAfterDeadline(Date.now() + limits.timeMs);
  context.runtime.setInterruptHandler((runtime) => {
    if (deadlineCheck(runtime)) timedOut = true;
    return timedOut;
  });
  const result = context.evalCode(code, fileName);
  context.runtime.removeInterruptHandler();
  if (!result.error) {
    result.value.dispose();
    return { ok: true };
  }
  const dumped: unknown = context.dump(result.error);
  result.error.dispose();
  const { message, stack } = describeError(dumped, limits, timedOut);
  return { ok: false, message, line: lineFromStack(stack, fileName) };
}

function defineFunction(context: QuickJSContext, name: string, fn: (...args: QuickJSHandle[]) => QuickJSHandle | undefined): void {
  const handle = context.newFunction(name, fn);
  context.setProp(context.global, name, handle);
  handle.dispose();
}

export function runJob(module: QuickJSWASMModule, job: EngineJob, libraries: Libraries): EngineOutcome {
  const logs: LogLine[] = [];
  const errors: ScriptError[] = [];
  let output: unknown = undefined;
  let currentScript = "setup";

  const runtime = module.newRuntime();
  runtime.setMemoryLimit(job.limits.memoryBytes);
  runtime.setMaxStackSize(job.limits.stackBytes);
  const context = runtime.newContext();
  try {
    defineFunction(context, "__zmanLog", (levelHandle, textHandle) => {
      if (logs.length >= MAX_LOG_LINES) return undefined;
      const level = context.getString(levelHandle) as LogLevel;
      logs.push({
        level: LOG_LEVELS.includes(level) ? level : "log",
        text: truncate(textHandle ? context.getString(textHandle) : "", MAX_LOG_TEXT),
        script: currentScript,
      });
      return undefined;
    });
    defineFunction(context, "__zmanLibrarySource", (nameHandle) => {
      const name = context.getString(nameHandle);
      return Object.hasOwn(libraries, name) ? context.newString(libraries[name]!) : undefined;
    });
    defineFunction(context, "__zmanEmit", (jsonHandle) => {
      try {
        output = JSON.parse(context.getString(jsonHandle));
      } catch {
        output = undefined;
      }
      return undefined;
    });
    const inputHandle = context.newString(JSON.stringify(job.input ?? null));
    context.setProp(context.global, "__zmanInputJson", inputHandle);
    inputHandle.dispose();

    const setup = evaluate(context, `${BASE_PRELUDE}\n${job.setup}`, "setup.js", job.limits);
    if (!setup.ok) {
      errors.push({ script: "setup", message: setup.message ?? "setup failed" });
      return { logs, errors, output };
    }

    job.scripts.forEach((script, index) => {
      currentScript = script.name;
      const nameJson = JSON.stringify(script.name);
      evaluate(context, `typeof __zmanBegin === "function" && __zmanBegin(${nameJson});`, "hook.js", job.limits);
      const result = evaluate(context, wrapScript(script.code), scriptFileName(index), job.limits);
      if (!result.ok) errors.push({ script: script.name, message: result.message ?? "script failed", line: result.line });
      evaluate(context, `typeof __zmanEnd === "function" && __zmanEnd(${nameJson}, ${result.ok});`, "hook.js", job.limits);
    });

    currentScript = "teardown";
    const teardown = evaluate(context, job.teardown, "teardown.js", job.limits);
    if (!teardown.ok) errors.push({ script: "teardown", message: teardown.message ?? "teardown failed" });
    return { logs, errors, output };
  } finally {
    context.dispose();
    runtime.dispose();
  }
}
