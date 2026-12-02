import type { Collection, Environment, KV, LocalScope, LocalValues } from "../model/types";
import { buildVarMap, type VarMap } from "./variables";

export const GLOBALS_SCOPE: LocalScope = "globals";

export function collectionScope(id: string): LocalScope {
  return `collection:${id}`;
}

export function environmentScope(id: string): LocalScope {
  return `environment:${id}`;
}

export function emptyLocalValues(): LocalValues {
  return { version: 1, values: {} };
}

export function withCurrent(rows: KV[] | undefined, current: Record<string, string> | undefined): KV[] | undefined {
  if (!rows || !current) return rows;
  return rows.map((row) => (Object.hasOwn(current, row.id) ? { ...row, value: current[row.id]! } : row));
}

export function varsFor(
  globals: KV[],
  collection: Collection | undefined,
  environment: Environment | undefined,
  local: LocalValues,
): VarMap {
  return buildVarMap(
    withCurrent(globals, local.values[GLOBALS_SCOPE]),
    collection && withCurrent(collection.variables, local.values[collectionScope(collection.id)]),
    environment && withCurrent(environment.variables, local.values[environmentScope(environment.id)]),
  );
}

export interface LocalOwners {
  globals: KV[];
  collections: Collection[];
  environments: Environment[];
}

function rowsOf(owners: LocalOwners, scope: string): KV[] | undefined {
  if (scope === GLOBALS_SCOPE) return owners.globals;
  const colon = scope.indexOf(":");
  const kind = scope.slice(0, colon);
  const id = scope.slice(colon + 1);
  if (kind === "collection") return owners.collections.find((c) => c.id === id)?.variables;
  if (kind === "environment") return owners.environments.find((e) => e.id === id)?.variables;
  return undefined;
}

export function pruneLocalValues(local: LocalValues, owners: LocalOwners): LocalValues {
  const values: LocalValues["values"] = {};
  for (const [scope, entries] of Object.entries(local.values)) {
    const rows = rowsOf(owners, scope);
    if (!rows || !entries) continue;
    const ids = new Set(rows.map((row) => row.id));
    const kept = Object.fromEntries(Object.entries(entries).filter(([id]) => ids.has(id)));
    if (Object.keys(kept).length > 0) values[scope as LocalScope] = kept;
  }
  return { version: 1, values };
}

export function isLocalValues(value: unknown): value is LocalValues {
  if (typeof value !== "object" || value === null) return false;
  const values = (value as { values?: unknown }).values;
  if (typeof values !== "object" || values === null || Array.isArray(values)) return false;
  return Object.values(values).every(
    (entries) =>
      typeof entries === "object" &&
      entries !== null &&
      !Array.isArray(entries) &&
      Object.values(entries).every((v) => typeof v === "string"),
  );
}
