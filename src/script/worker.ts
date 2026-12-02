import { runJob, type EngineJob, type EngineOutcome } from "./engine";
import { loadBrowserModule } from "./module";
import { LIBRARIES } from "./vendor";

export interface WorkerRequest {
  id: number;
  job: EngineJob;
}

export type WorkerResponse = { id: number; outcome: EngineOutcome } | { id: number; fatal: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse): void;
};

scope.onmessage = async (event) => {
  const { id, job } = event.data;
  try {
    const module = await loadBrowserModule();
    scope.postMessage({ id, outcome: runJob(module, job, LIBRARIES) });
  } catch (error) {
    scope.postMessage({ id, fatal: error instanceof Error ? error.message : String(error) });
  }
};
