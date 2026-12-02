import type { BodyMode } from "../model/types";
import type { LogLine, ScriptError } from "./engine";

export type ScriptEvent = "prerequest" | "test";

export type VarScopeName = "globals" | "collection" | "environment";

export const VAR_SCOPES: readonly VarScopeName[] = ["globals", "collection", "environment"];

export interface ScriptVarScope {
  name: VarScopeName;
  available: boolean;
  values: Record<string, string>;
}

export interface ScriptRequest {
  method: string;
  url: string;
  headers: [string, string][];
  body: { mode: BodyMode; raw?: string };
}

export interface ScriptResponse {
  code: number;
  status: string;
  headers: [string, string][];
  responseTime: number;
  responseSize: number;
  text: string | null;
}

export interface ScriptInfo {
  requestName: string;
  requestId: string;
  iteration: number;
}

export interface ScriptInput {
  event: ScriptEvent;
  info: ScriptInfo;
  scopes: ScriptVarScope[];
  local: Record<string, string>;
  request: ScriptRequest;
  response?: ScriptResponse;
}

export type VarOp =
  | { scope: VarScopeName; op: "set"; key: string; value: string }
  | { scope: VarScopeName; op: "unset"; key: string }
  | { scope: VarScopeName; op: "clear" };

export interface TestResult {
  name: string;
  passed: boolean;
  skipped?: boolean;
  error?: string;
  script: string;
}

export interface ScriptOutput {
  varOps: VarOp[];
  local: Record<string, string>;
  request?: ScriptRequest;
  tests: TestResult[];
}

export interface ScriptRunResult extends ScriptOutput {
  logs: LogLine[];
  errors: ScriptError[];
}
