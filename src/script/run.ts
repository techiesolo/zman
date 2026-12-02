import type { BodyMode } from "../model/types";
import type { EngineExecutor } from "./client";
import { DEFAULT_LIMITS, type EngineLimits, type EngineOutcome, type ScriptSource } from "./engine";
import PRELUDE from "./prelude.js?raw";
import { VAR_SCOPES, type ScriptInput, type ScriptOutput, type ScriptRequest, type ScriptRunResult, type TestResult, type VarOp } from "./types";

export const MAX_VALUE_LENGTH = 1024 * 1024;
export const MAX_KEY_LENGTH = 1000;
export const MAX_ENTRIES = 1000;
export const MAX_ERROR_LENGTH = 10_000;

const BODY_MODES: readonly BodyMode[] = ["none", "raw", "urlencoded", "formdata", "binary", "graphql"];

export const MALFORMED_OUTPUT = "The script engine returned malformed output";

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isShortString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

function isVarOp(value: unknown): value is VarOp {
  if (!isObj(value) || !VAR_SCOPES.includes(value.scope as never)) return false;
  if (value.op === "clear") return true;
  if (!isShortString(value.key, MAX_KEY_LENGTH)) return false;
  if (value.op === "unset") return true;
  return value.op === "set" && isShortString(value.value, MAX_VALUE_LENGTH);
}

function isLocal(value: unknown): value is Record<string, string> {
  if (!isObj(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length <= MAX_ENTRIES &&
    entries.every(([key, v]) => key.length <= MAX_KEY_LENGTH && isShortString(v, MAX_VALUE_LENGTH))
  );
}

function isTest(value: unknown): value is TestResult {
  return (
    isObj(value) &&
    isShortString(value.name, MAX_KEY_LENGTH * 10) &&
    typeof value.passed === "boolean" &&
    (value.skipped === undefined || typeof value.skipped === "boolean") &&
    (value.error === undefined || typeof value.error === "string") &&
    typeof value.script === "string"
  );
}

function isRequest(value: unknown): value is ScriptRequest {
  if (!isObj(value) || !isObj(value.body)) return false;
  return (
    isShortString(value.method, MAX_KEY_LENGTH) &&
    isShortString(value.url, MAX_VALUE_LENGTH) &&
    Array.isArray(value.headers) &&
    value.headers.length <= MAX_ENTRIES &&
    value.headers.every(
      (pair) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        isShortString(pair[0], MAX_KEY_LENGTH) &&
        isShortString(pair[1], MAX_VALUE_LENGTH),
    ) &&
    BODY_MODES.includes(value.body.mode as BodyMode) &&
    (value.body.raw === undefined || isShortString(value.body.raw, MAX_VALUE_LENGTH * 10))
  );
}

function truncate(text: string): string {
  return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH)}…` : text;
}

export function readOutput(output: unknown): ScriptOutput | null {
  if (!isObj(output)) return null;
  const { varOps, local, tests, request } = output;
  if (!Array.isArray(varOps) || varOps.length > MAX_ENTRIES || !varOps.every(isVarOp)) return null;
  if (!isLocal(local)) return null;
  if (!Array.isArray(tests) || tests.length > MAX_ENTRIES || !tests.every(isTest)) return null;
  if (request !== undefined && !isRequest(request)) return null;
  return {
    varOps: varOps.map((op) => ({ ...op })),
    local: { ...local },
    tests: tests.map((t) => ({ ...t, ...(t.error === undefined ? {} : { error: truncate(t.error) }) })),
    ...(request === undefined ? {} : { request: request as ScriptRequest }),
  };
}

export function toRunResult(outcome: EngineOutcome, input: ScriptInput): ScriptRunResult {
  const output = readOutput(outcome.output);
  if (output) return { ...output, logs: outcome.logs, errors: outcome.errors };
  const errors = outcome.errors.length > 0 ? outcome.errors : [{ script: "engine", message: MALFORMED_OUTPUT }];
  return { varOps: [], local: { ...input.local }, tests: [], logs: outcome.logs, errors };
}

export async function runScriptChain(
  execute: EngineExecutor,
  scripts: ScriptSource[],
  input: ScriptInput,
  limits: EngineLimits = DEFAULT_LIMITS,
): Promise<ScriptRunResult> {
  const outcome = await execute({ setup: PRELUDE, scripts, teardown: "__zman.finish();", input, limits });
  return toRunResult(outcome, input);
}
