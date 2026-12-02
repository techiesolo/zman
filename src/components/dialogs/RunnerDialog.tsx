import { CheckCircle2, CircleSlash, Loader2, Play, ShieldAlert, Square, XCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatDuration } from "../../lib/format";
import { clampDelay, listRunnable, type RunOptions, type RunRow, type RunState, type RunSummary } from "../../lib/runner";
import { locate } from "../../lib/tree";
import { useApp } from "../../store/app";
import { startRun, untrustedScriptSources, type RunHandle } from "../../store/runner";
import { ResponseContent } from "../ResponseViewer";
import { ConsoleList, testCounts } from "../ScriptResults";
import { MethodBadge } from "../ui/bits";
import { Modal } from "../ui/Modal";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

function StateIcon({ state }: { state: RunState }) {
  switch (state) {
    case "running":
      return <Loader2 size={14} className="spin flex-none text-primary" aria-label="running" />;
    case "passed":
      return <CheckCircle2 size={14} className="flex-none text-ok" aria-label="passed" />;
    case "failed":
      return <XCircle size={14} className="flex-none text-destructive" aria-label="failed" />;
    case "cancelled":
    case "skipped":
      return <CircleSlash size={14} className="flex-none text-muted-foreground" aria-label={state} />;
    case "pending":
      return <span className="size-3.5 flex-none" />;
  }
}

function RowDetail({ row }: { row: RunRow }) {
  const outcome = row.outcome;
  if (!outcome) return <p className="m-0 p-3 text-xs text-muted-foreground">Not run.</p>;
  if (outcome.response) {
    return <ResponseContent response={outcome.response} scripts={outcome} />;
  }
  return (
    <div className="flex flex-col gap-2 overflow-auto p-3">
      {outcome.error && <div className="selectable font-mono text-xs text-destructive">{outcome.error.message}</div>}
      <ConsoleList logs={outcome.logs} scriptErrors={outcome.scriptErrors} />
    </div>
  );
}

export function RunnerDialog({ collectionId, folderId }: { collectionId: string; folderId: string | null }) {
  const app = useApp.getState();
  const collection = useApp((s) => s.collections.find((c) => c.id === collectionId));
  const items = useMemo(() => (collection ? listRunnable(collection, folderId) : []), [collection, folderId]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(items.map((item) => item.requestId)));
  const [options, setOptions] = useState<RunOptions>({ stopOnFailure: false, delayMs: 0 });
  const [rows, setRows] = useState<RunRow[] | null>(null);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const handle = useRef<RunHandle | null>(null);
  const running = rows !== null && summary === null;

  useEffect(() => () => handle.current?.cancel(), []);

  if (!collection) return null;
  const folderName = folderId ? locate(collection, folderId)?.item.name : undefined;
  const chosen = items.filter((item) => selected.has(item.requestId));
  const untrusted = untrustedScriptSources(collectionId, chosen);

  const run = (runScripts: boolean) => {
    if (runScripts && untrusted.length > 0) app.updateCollection(collectionId, (c) => void (c.trusted = true));
    const initial: RunRow[] = chosen.map((item) => ({ item, state: "pending" }));
    setRows(initial);
    setSummary(null);
    setFocused(null);
    handle.current = startRun({
      collectionId,
      items: chosen,
      options,
      runScripts,
      onUpdate: (index, row) => setRows((current) => (current ? current.map((r, i) => (i === index ? row : r)) : current)),
    });
    void handle.current.done.then(setSummary);
  };

  const toggle = (requestId: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(requestId);
      else next.delete(requestId);
      return next;
    });

  const shown: RunRow[] = rows ?? items.map((item) => ({ item, state: "pending" }));
  const focusedRow = focused !== null ? rows?.[focused] : undefined;

  return (
    <Modal
      title={`Run ${folderName ? `folder: ${folderName}` : `collection: ${collection.name}`}`}
      onClose={app.closeDialog}
      width={960}
      tall
      footer={
        <>
          {summary && (
            <span className="mr-auto text-xs text-muted-foreground">
              {summary.passed} passed, {summary.failed} failed
              {summary.cancelled + summary.skipped > 0 ? `, ${summary.cancelled + summary.skipped} not run` : ""}
            </span>
          )}
          {running ? (
            <Button type="button" variant="outline" onClick={() => handle.current?.cancel()}>
              <Square size={13} /> Stop
            </Button>
          ) : untrusted.length > 0 ? (
            <>
              <Button type="button" variant="outline" disabled={chosen.length === 0} onClick={() => run(false)}>
                Run without scripts
              </Button>
              <Button type="button" disabled={chosen.length === 0} onClick={() => run(true)}>
                <ShieldAlert size={13} /> Trust and run
              </Button>
            </>
          ) : (
            <Button type="button" disabled={chosen.length === 0} onClick={() => run(true)}>
              <Play size={13} /> {rows ? "Run again" : `Run ${chosen.length}`}
            </Button>
          )}
        </>
      }
    >
      <div className="-m-4 flex min-h-0 flex-1 flex-col">
        <div className="flex flex-none flex-wrap items-center gap-4 border-b border-border px-4 py-2 text-xs">
          <label className="flex items-center gap-2">
            <Switch
              aria-label="Stop on first failure"
              checked={options.stopOnFailure}
              disabled={running}
              onCheckedChange={(stopOnFailure) => setOptions((o) => ({ ...o, stopOnFailure }))}
            />
            Stop on first failure
          </label>
          <label className="flex items-center gap-2">
            Delay
            <Input
              className="h-7 w-20 text-right"
              aria-label="Delay between requests in milliseconds"
              inputMode="numeric"
              disabled={running}
              value={options.delayMs === 0 ? "" : String(options.delayMs)}
              placeholder="0"
              onChange={(e) => setOptions((o) => ({ ...o, delayMs: clampDelay(Number(e.target.value.replace(/\D/g, "")) || 0) }))}
            />
            ms
          </label>
          {untrusted.length > 0 && !running && (
            <span className="flex items-center gap-1.5 text-warn">
              <ShieldAlert size={13} /> This collection is not trusted; {untrusted.length} script source(s) would run.
            </span>
          )}
        </div>

        <div className="flex min-h-0 flex-1">
          <ul className="m-0 w-[42%] min-w-0 flex-none list-none overflow-auto border-r border-border p-0" aria-label="Requests to run">
            {shown.length === 0 && <li className="p-4 text-xs text-muted-foreground">There are no requests here.</li>}
            {shown.map((row, index) => {
              const counts = row.outcome ? testCounts(row.outcome.tests) : null;
              const status = row.outcome?.response?.status;
              return (
                <li
                  key={row.item.requestId}
                  className={`flex items-center gap-2 border-b border-border px-3 py-1.5 text-[13px] ${focused === index ? "bg-accent" : ""} ${rows ? "cursor-pointer hover:bg-accent/60" : ""}`}
                  onClick={() => rows && setFocused(index)}
                >
                  {!rows && (
                    <Checkbox
                      aria-label={`Include ${row.item.name}`}
                      checked={selected.has(row.item.requestId)}
                      onCheckedChange={(on) => toggle(row.item.requestId, on === true)}
                    />
                  )}
                  {rows && <StateIcon state={row.state} />}
                  <MethodBadge method={row.item.method} className="w-9" />
                  <span className="min-w-0 flex-1 truncate" title={[...row.item.path, row.item.name].join(" / ")}>
                    {row.item.path.length > 0 && <span className="text-muted-foreground">{row.item.path.join(" / ")} / </span>}
                    {row.item.name}
                  </span>
                  {status !== undefined && <span className="flex-none text-xs tabular-nums">{status}</span>}
                  {row.outcome?.response && (
                    <span className="flex-none text-xs text-muted-foreground tabular-nums">{formatDuration(row.outcome.response.timeMs)}</span>
                  )}
                  {counts && counts.total > 0 && (
                    <span className={`flex-none text-xs tabular-nums ${counts.failed > 0 ? "text-destructive" : "text-ok"}`}>
                      {counts.passed}/{counts.total}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {focusedRow ? (
              <RowDetail row={focusedRow} />
            ) : (
              <p className="m-0 p-4 text-xs text-muted-foreground">
                {rows
                  ? "Select a request to see its response, tests and console."
                  : "Requests run one after another, in this order, using their saved version. Variables set by one request's scripts are visible to the next."}
              </p>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
