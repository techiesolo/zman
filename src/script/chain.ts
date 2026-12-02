import { collectionScope, environmentScope, GLOBALS_SCOPE, withCurrent } from "../lib/localValues";
import { buildVarMap } from "../lib/variables";
import { newId } from "../model/factory";
import type {
  Collection,
  Environment,
  FolderItem,
  HttpRequestSpec,
  HttpResponseData,
  KV,
  LocalValues,
  RequestDef,
  Scripts,
} from "../model/types";
import type { ScriptSource } from "./engine";
import type { ScriptRequest, ScriptResponse, ScriptVarScope } from "./types";

export const MAX_SCRIPT_BODY_CHARS = 10 * 1024 * 1024;

export interface ScriptChain {
  pre: ScriptSource[];
  post: ScriptSource[];
}

export function collectScripts(
  collection: Collection | undefined,
  ancestors: FolderItem[],
  request: RequestDef,
  requestName: string,
): ScriptChain {
  const chain: ScriptChain = { pre: [], post: [] };
  const add = (scripts: Scripts | undefined, name: string) => {
    if (scripts?.pre.trim()) chain.pre.push({ name, code: scripts.pre });
    if (scripts?.post.trim()) chain.post.push({ name, code: scripts.post });
  };
  if (collection) add(collection.scripts, `Collection: ${collection.name}`);
  for (const folder of ancestors) add(folder.scripts, `Folder: ${folder.name}`);
  add(request.scripts, `Request: ${requestName}`);
  return chain;
}

export function isChainEmpty(chain: ScriptChain): boolean {
  return chain.pre.length === 0 && chain.post.length === 0;
}

function scopeValues(rows: KV[] | undefined, current: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(buildVarMap(withCurrent(rows, current)));
}

export function scriptScopes(
  globals: KV[],
  collection: Collection | undefined,
  environment: Environment | undefined,
  local: LocalValues,
): ScriptVarScope[] {
  return [
    { name: "globals", available: true, values: scopeValues(globals, local.values[GLOBALS_SCOPE]) },
    {
      name: "collection",
      available: !!collection,
      values: collection ? scopeValues(collection.variables, local.values[collectionScope(collection.id)]) : {},
    },
    {
      name: "environment",
      available: !!environment,
      values: environment ? scopeValues(environment.variables, local.values[environmentScope(environment.id)]) : {},
    },
  ];
}

export function draftToScriptRequest(request: RequestDef): ScriptRequest {
  return {
    method: request.method.trim().toUpperCase() || "GET",
    url: request.url,
    headers: request.headers.filter((h) => h.enabled && h.key.trim() !== "").map((h) => [h.key, h.value]),
    body: request.body.mode === "raw" ? { mode: "raw", raw: request.body.raw } : { mode: request.body.mode },
  };
}

export function specToScriptRequest(spec: HttpRequestSpec, request: RequestDef): ScriptRequest {
  return {
    method: spec.method,
    url: spec.url,
    headers: spec.headers.map(([key, value]) => [key, value]),
    body: spec.body.kind === "raw" && request.body.mode === "raw" ? { mode: "raw", raw: spec.body.text } : { mode: request.body.mode },
  };
}

export function toScriptResponse(response: HttpResponseData, maxChars = MAX_SCRIPT_BODY_CHARS): ScriptResponse {
  const text = response.body.kind === "text" && response.body.text.length <= maxChars ? response.body.text : null;
  return {
    code: response.status,
    status: response.statusText,
    headers: response.headers.map(([key, value]) => [key, value]),
    responseTime: response.timeMs,
    responseSize: response.sizeBytes,
    text,
  };
}

export function applyRequestEdits(request: RequestDef, edited: ScriptRequest): RequestDef {
  const next = structuredClone(request);
  next.method = edited.method;
  next.url = edited.url;
  next.headers = edited.headers.map(([key, value]) => ({ id: newId(), key, value, enabled: true }));
  if (next.body.mode === "raw" && edited.body.mode === "raw" && edited.body.raw !== undefined) next.body.raw = edited.body.raw;
  return next;
}
