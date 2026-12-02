import { browserEngine, type EngineExecutor } from "./client";

let engine: EngineExecutor | null = null;

export function scriptEngine(): EngineExecutor {
  engine ??= browserEngine();
  return engine;
}

export function setScriptEngine(next: EngineExecutor | null): void {
  engine = next;
}
