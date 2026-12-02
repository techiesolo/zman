import { backend } from "../backend";
import { runSequence, type RunnableItem, type RunOptions, type RunRow, type RunSummary } from "../lib/runner";
import { locate } from "../lib/tree";
import { newId } from "../model/factory";
import { collectScripts, isChainEmpty, type ScriptChain } from "../script/chain";
import { chainSources, executeRequest, historyEntryFor, useApp } from "./app";

export interface RunHandle {
  cancel(): void;
  done: Promise<RunSummary>;
}

export interface StartRunInput {
  collectionId: string;
  items: RunnableItem[];
  options: RunOptions;
  runScripts: boolean;
  onUpdate(index: number, row: RunRow): void;
  sleep?: (ms: number) => Promise<void>;
}

const NO_SCRIPTS: ScriptChain = { pre: [], post: [] };

function chainFor(collectionId: string, requestId: string): ScriptChain {
  const collection = useApp.getState().collections.find((c) => c.id === collectionId);
  const found = collection && locate(collection, requestId);
  if (!collection || !found || found.item.type !== "request") return NO_SCRIPTS;
  return collectScripts(collection, found.ancestors, found.item.request, found.item.name);
}

export function untrustedScriptSources(collectionId: string, items: RunnableItem[]): string[] {
  const collection = useApp.getState().collections.find((c) => c.id === collectionId);
  if (!collection || collection.trusted === true) return [];
  const chains = items.map((item) => chainFor(collectionId, item.requestId)).filter((chain) => !isChainEmpty(chain));
  return [...new Set(chains.flatMap(chainSources))];
}

export function startRun({ collectionId, items, options, runScripts, onUpdate, sleep }: StartRunInput): RunHandle {
  let cancelled = false;
  let inFlight: string | null = null;
  const isCancelled = () => cancelled;
  const wait = sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const scriptsRun = runScripts && untrustedScriptSources(collectionId, items).length === 0;
  const done = runSequence(items, options, {
    isCancelled,
    onUpdate,
    sleep: wait,
    async execute(item) {
      const collection = useApp.getState().collections.find((c) => c.id === collectionId);
      const found = collection && locate(collection, item.requestId);
      if (!collection || !found || found.item.type !== "request") {
        return {
          response: null,
          error: { kind: "other", message: "The request no longer exists." },
          tests: [],
          logs: [],
          scriptErrors: [],
        };
      }
      const request = structuredClone(found.item.request);
      const sendId = newId();
      inFlight = sendId;
      const result = await executeRequest(
        {
          collection,
          ancestors: found.ancestors,
          request,
          requestName: found.item.name,
          requestId: found.item.id,
          sendId,
          chain: scriptsRun ? collectScripts(collection, found.ancestors, request, found.item.name) : NO_SCRIPTS,
        },
        () => !cancelled,
      );
      inFlight = null;
      if (!result) return null;
      const entry = historyEntryFor(found.item.name, request, { collectionId, requestId: found.item.id }, result);
      if (entry) useApp.getState().recordHistory(entry);
      return { response: result.response, error: result.error, tests: result.tests, logs: result.logs, scriptErrors: result.scriptErrors };
    },
  });

  return {
    cancel() {
      if (cancelled) return;
      cancelled = true;
      if (inFlight) void backend.cancel(inFlight);
    },
    done,
  };
}
