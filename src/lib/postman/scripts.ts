import { emptyScripts, hasScripts } from "../../model/factory";
import type { Scripts } from "../../model/types";

type Obj = Record<string, unknown>;

const LISTEN_TO_SLOT = { prerequest: "pre", test: "post" } as const;
type Listen = keyof typeof LISTEN_TO_SLOT;

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function listenOf(event: unknown): Listen | null {
  if (!isObj(event) || typeof event.listen !== "string") return null;
  return Object.hasOwn(LISTEN_TO_SLOT, event.listen) ? (event.listen as Listen) : null;
}

function sourceOf(event: Obj): string {
  const script = isObj(event.script) ? event.script : {};
  const exec = script.exec;
  if (Array.isArray(exec)) return exec.map((line) => (typeof line === "string" ? line : String(line))).join("\n");
  return typeof exec === "string" ? exec : "";
}

export interface LiftedScripts {
  scripts: Scripts | undefined;
  rest: unknown[] | undefined;
}

export function liftScripts(event: unknown): LiftedScripts {
  if (!Array.isArray(event)) return { scripts: undefined, rest: undefined };
  const scripts = emptyScripts();
  const rest: unknown[] = [];
  for (const entry of event) {
    const listen = listenOf(entry);
    if (!listen || (entry as Obj).disabled === true) {
      rest.push(entry);
      continue;
    }
    const source = sourceOf(entry as Obj);
    if (source.trim() === "") continue;
    const slot = LISTEN_TO_SLOT[listen];
    scripts[slot] = scripts[slot] === "" ? source : `${scripts[slot]}\n\n${source}`;
  }
  return { scripts: hasScripts(scripts) ? scripts : undefined, rest: rest.length > 0 ? rest : undefined };
}

export function lowerScripts(scripts: Scripts | undefined, rest: unknown): unknown[] | undefined {
  const events = Array.isArray(rest) ? [...rest] : [];
  for (const [listen, slot] of Object.entries(LISTEN_TO_SLOT) as [Listen, keyof Scripts][]) {
    const code = scripts?.[slot] ?? "";
    if (code.trim() === "") continue;
    events.push({ listen, script: { type: "text/javascript", exec: code.split("\n") } });
  }
  return events.length > 0 ? events : undefined;
}
