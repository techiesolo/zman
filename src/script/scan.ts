import { walk } from "../lib/tree";
import type { Collection, Scripts } from "../model/types";

const UNSUPPORTED_PATTERNS: [RegExp, string][] = [
  [/\bpm\.sendRequest\b/, "pm.sendRequest"],
  [/\bpm\.execution\.setNextRequest\b/, "pm.execution.setNextRequest"],
  [/\bpostman\.setNextRequest\b/, "postman.setNextRequest"],
  [/\bpm\.execution\.skipRequest\b/, "pm.execution.skipRequest"],
  [/\bpm\.visualizer\b/, "pm.visualizer"],
  [/\bpm\.cookies\b/, "pm.cookies"],
  [/\bpm\.vault\b/, "pm.vault"],
  [/(^|[^\w$.])_\.\w+\s*\(/m, "lodash (_)"],
];

const SUPPORTED_MODULES = new Set(["crypto-js", "chai"]);

export function scanUnsupported(code: string): string[] {
  const found = new Set<string>();
  for (const [pattern, name] of UNSUPPORTED_PATTERNS) if (pattern.test(code)) found.add(name);
  for (const match of code.matchAll(/\brequire\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g)) {
    const name = match[2]!;
    if (!SUPPORTED_MODULES.has(name)) found.add(`require('${name}')`);
  }
  return [...found].sort();
}

export function scanCollection(collection: Collection): string[] {
  const found = new Set<string>();
  const add = (scripts: Scripts | undefined) => {
    if (!scripts) return;
    for (const name of scanUnsupported(`${scripts.pre}\n${scripts.post}`)) found.add(name);
  };
  add(collection.scripts);
  walk(collection.items, (item) => add(item.type === "folder" ? item.scripts : item.request.scripts));
  return [...found].sort();
}
