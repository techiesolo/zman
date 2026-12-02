import { File as FileIcon, RotateCcw, Trash2, X } from "lucide-react";
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { backend } from "../../backend";
import { KV_KEY_DEFAULT, kvKeyFromPointer } from "../../lib/layout";
import { newId } from "../../model/factory";
import type { FormPart, KV } from "../../model/types";
import { useApp } from "../../store/app";
import { VarInput } from "./VarInput";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tip";
import { Input } from "@/components/ui/input";
import { Checkbox } from "./checkbox";
import { OptionSelect } from "./OptionSelect";

export interface CurrentValues {
  values: Record<string, string> | undefined;
  onChange(id: string, value: string | undefined): void;
}

interface KVTableProps<T extends KV> {
  rows: T[];
  onChange(rows: T[]): void;
  /** Builds the row that typing into the empty last line creates. */
  make(id: string): T;
  keyLabel?: string;
  valueLabel?: string;
  /** Rows are fixed (path variables): only values can be edited. */
  fixedKeys?: boolean;
  /** Rows are multipart form parts and can be switched to file uploads. */
  fileParts?: boolean;
  /** Color `{{variables}}` in keys and values. Off for variable definitions' keys. */
  variablesInKey?: boolean;
  current?: CurrentValues;
  ariaLabel: string;
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/**
 * An editable key/value grid. The last line is always an empty "ghost" row;
 * typing into it turns it into a real row under the same React key, so the
 * input keeps focus while a fresh ghost appears below.
 */
export function KVTable<T extends KV>({
  rows,
  onChange,
  make,
  keyLabel = "Key",
  valueLabel = "Value",
  fixedKeys = false,
  fileParts = false,
  variablesInKey = true,
  current,
  ariaLabel,
}: KVTableProps<T>) {
  const ghostId = useRef(newId());
  if (rows.some((row) => row.id === ghostId.current)) ghostId.current = newId();

  const ghost = make(ghostId.current);
  const lines = fixedKeys ? rows : [...rows, ghost];

  const update = (id: string, patch: Partial<KV> | Partial<FormPart>) => {
    if (id === ghostId.current) onChange([...rows, { ...ghost, ...patch }]);
    else onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };
  const remove = (id: string) => onChange(rows.filter((row) => row.id !== id));

  const table = useRef<HTMLDivElement>(null);
  const kvKey = useApp((s) => s.layout.kvKey);
  const side = fixedKeys ? 0 : 30;
  const valueColumns = current
    ? `minmax(0,${(1 - kvKey) / 2}fr) minmax(0,${(1 - kvKey) / 2}fr)`
    : `minmax(0,${1 - kvKey}fr)`;
  const columns = `${fixedKeys ? "" : "30px "}minmax(0,${kvKey}fr) ${valueColumns}${fixedKeys ? "" : " 30px"}`;

  const startColumnDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const move = (ev: PointerEvent) => {
      const rect = table.current?.getBoundingClientRect();
      if (!rect) return;
      useApp.getState().setLayout({ kvKey: kvKeyFromPointer(ev.clientX, rect.left, rect.width, side, side) });
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  };

  const cell = "flex min-w-0 items-center border-l border-border";

  return (
    <div ref={table} role="table" aria-label={ariaLabel} className="relative rounded-md border border-border text-[13px]">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize columns"
        title="Drag to resize, double-click to reset"
        className="absolute inset-y-0 z-10 w-[7px] cursor-col-resize hover:bg-primary/40"
        style={{ left: `calc(${side}px + (100% - ${2 * side}px) * ${kvKey} - 3px)` }}
        onPointerDown={startColumnDrag}
        onDoubleClick={() => useApp.getState().setLayout({ kvKey: KV_KEY_DEFAULT })}
      />
      <div role="row" className="grid bg-muted text-xs font-medium text-muted-foreground" style={{ gridTemplateColumns: columns }}>
        {!fixedKeys && <div />}
        <div role="columnheader" className={`${fixedKeys ? "" : "border-l border-border"} px-2 py-1.5`}>
          {keyLabel}
        </div>
        <div role="columnheader" className="border-l border-border px-2 py-1.5">
          {valueLabel}
        </div>
        {current && (
          <div role="columnheader" className="border-l border-border px-2 py-1.5">
            <Tip label="Kept on this computer only: never exported or synced. Scripts write here.">
              <span>Current value</span>
            </Tip>
          </div>
        )}
        {!fixedKeys && <div />}
      </div>

      {lines.map((row) => {
        const isGhost = row.id === ghostId.current && !fixedKeys;
        const part = fileParts ? (row as unknown as FormPart) : null;
        const dim = !row.enabled && !isGhost ? "opacity-50" : "";
        return (
          <div
            role="row"
            key={row.id}
            className="group grid border-t border-border"
            style={{ gridTemplateColumns: columns }}
          >
            {!fixedKeys && (
              <div className="flex items-center justify-center">
                {!isGhost && (
                  <Checkbox
                    checked={row.enabled}
                    aria-label={`Enable ${row.key || "row"}`}
                    onCheckedChange={(enabled) => update(row.id, { enabled: enabled === true })}
                  />
                )}
              </div>
            )}

            <div role="cell" className={`${fixedKeys ? "flex min-w-0 items-center" : cell} ${dim}`}>
              {fixedKeys ? (
                <span className="selectable truncate px-2 font-mono text-[12.5px] text-muted-foreground">:{row.key}</span>
              ) : variablesInKey ? (
                <VarInput value={row.key} onChange={(key) => update(row.id, { key })} placeholder={keyLabel} ariaLabel={keyLabel} />
              ) : (
                <Input
                  variant="cell"
                  value={row.key}
                  placeholder={keyLabel}
                  aria-label={keyLabel}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => update(row.id, { key: e.target.value })}
                />
              )}
              {part && (
                <OptionSelect
                  ariaLabel="Part type"
                  size="sm"
                  className="mr-1 flex-none border-transparent text-muted-foreground hover:bg-accent dark:bg-transparent"
                  value={part.type}
                  onChange={(type) => update(row.id, { type, value: "" })}
                  options={[
                    { value: "text", label: "Text" },
                    { value: "file", label: "File" },
                  ]}
                />
              )}
            </div>

            <div role="cell" className={`${cell} ${dim}`}>
              {part?.type === "file" ? (
                <div className="flex min-w-0 flex-1 items-center gap-1 px-1.5">
                  <Tip label={row.value || undefined}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-w-0"
                      onClick={async () => {
                        const path = await backend.pickFilePath();
                        if (path) update(row.id, { value: path });
                      }}
                    >
                      <FileIcon size={13} className="flex-none" />
                      <span className="truncate">{row.value ? basename(row.value) : "Choose file"}</span>
                    </Button>
                  </Tip>
                  {row.value && (
                    <Button type="button" variant="ghost" size="icon" aria-label="Clear file" onClick={() => update(row.id, { value: "" })}>
                      <X size={13} />
                    </Button>
                  )}
                </div>
              ) : (
                <VarInput
                  value={row.value}
                  onChange={(value) => update(row.id, { value })}
                  placeholder={valueLabel}
                  ariaLabel={valueLabel}
                />
              )}
            </div>

            {current && (
              <CurrentValueCell
                row={row}
                isGhost={isGhost}
                value={current.values?.[row.id]}
                onChange={(value) => current.onChange(row.id, value)}
                className={`${cell} ${dim}`}
              />
            )}

            {!fixedKeys && (
              <div className="flex items-center justify-center">
                {!isGhost && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                    aria-label={`Delete ${row.key || "row"}`}
                    onClick={() => remove(row.id)}
                  >
                    <Trash2 size={13} />
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CurrentValueCell({
  row,
  isGhost,
  value,
  onChange,
  className,
}: {
  row: KV;
  isGhost: boolean;
  value: string | undefined;
  onChange(value: string | undefined): void;
  className: string;
}) {
  if (isGhost) return <div role="cell" className={className} />;
  return (
    <div role="cell" className={className}>
      <VarInput
        value={value ?? ""}
        onChange={(next) => onChange(next)}
        placeholder={value === "" ? "Empty" : row.value || "Current value"}
        ariaLabel={`Current value of ${row.key || "row"}`}
      />
      {value !== undefined && (
        <Tip label="Reset to the shared value">
          <Button type="button" variant="ghost" size="icon" aria-label={`Reset ${row.key || "row"}`} onClick={() => onChange(undefined)}>
            <RotateCcw size={13} />
          </Button>
        </Tip>
      )}
    </div>
  );
}
