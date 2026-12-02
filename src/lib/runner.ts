import type { LogLine, ScriptError } from "../script/engine";
import type { TestResult } from "../script/types";
import type { Collection, HttpError, HttpResponseData, Item } from "../model/types";
import { locate } from "./tree";

export interface RunnableItem {
  requestId: string;
  name: string;
  method: string;
  path: string[];
}

export type RunState = "pending" | "running" | "passed" | "failed" | "cancelled" | "skipped";

export interface RunOutcome {
  response: HttpResponseData | null;
  error: HttpError | null;
  tests: TestResult[];
  logs: LogLine[];
  scriptErrors: ScriptError[];
}

export interface RunRow {
  item: RunnableItem;
  state: RunState;
  outcome?: RunOutcome;
}

export interface RunOptions {
  stopOnFailure: boolean;
  delayMs: number;
}

export interface RunSummary {
  passed: number;
  failed: number;
  cancelled: number;
  skipped: number;
}

export const MAX_DELAY_MS = 10_000;

export function listRunnable(collection: Collection, folderId: string | null): RunnableItem[] {
  let start: Item[] = collection.items;
  if (folderId) {
    const found = locate(collection, folderId);
    if (!found || found.item.type !== "folder") return [];
    start = found.item.items;
  }
  const out: RunnableItem[] = [];
  const visit = (items: Item[], path: string[]) => {
    for (const item of items) {
      if (item.type === "folder") visit(item.items, [...path, item.name]);
      else out.push({ requestId: item.id, name: item.name, method: item.request.method, path });
    }
  };
  visit(start, []);
  return out;
}

export function isFailure(outcome: RunOutcome): boolean {
  if (outcome.error && outcome.error.kind !== "cancelled") return true;
  if (outcome.scriptErrors.length > 0) return true;
  return outcome.tests.some((t) => !t.skipped && !t.passed);
}

export function clampDelay(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(MAX_DELAY_MS, Math.round(value));
}

export interface SequenceHooks {
  execute(item: RunnableItem, index: number): Promise<RunOutcome | null>;
  onUpdate(index: number, row: RunRow): void;
  isCancelled(): boolean;
  sleep(ms: number): Promise<void>;
}

export async function runSequence(items: RunnableItem[], options: RunOptions, hooks: SequenceHooks): Promise<RunSummary> {
  const summary: RunSummary = { passed: 0, failed: 0, cancelled: 0, skipped: 0 };
  let stopped = false;
  for (let index = 0; index < items.length; index++) {
    const item = items[index]!;
    if (stopped || hooks.isCancelled()) {
      summary.skipped++;
      hooks.onUpdate(index, { item, state: "skipped" });
      continue;
    }
    hooks.onUpdate(index, { item, state: "running" });
    const outcome = await hooks.execute(item, index);
    if (!outcome || hooks.isCancelled()) {
      summary.cancelled++;
      hooks.onUpdate(index, { item, state: "cancelled", ...(outcome ? { outcome } : {}) });
      stopped = true;
      continue;
    }
    const failed = isFailure(outcome);
    if (failed) summary.failed++;
    else summary.passed++;
    hooks.onUpdate(index, { item, state: failed ? "failed" : "passed", outcome });
    if (failed && options.stopOnFailure) {
      stopped = true;
      continue;
    }
    const delay = clampDelay(options.delayMs);
    if (delay > 0 && index < items.length - 1) await hooks.sleep(delay);
  }
  return summary;
}
