import { CheckCircle2, CircleSlash, XCircle } from "lucide-react";
import type { LogLine, ScriptError } from "../script/engine";
import type { TestResult } from "../script/types";

export interface ScriptOutputView {
  tests: TestResult[];
  logs: LogLine[];
  scriptErrors: ScriptError[];
}

export function testCounts(tests: TestResult[]): { passed: number; failed: number; total: number } {
  const counted = tests.filter((t) => !t.skipped);
  const passed = counted.filter((t) => t.passed).length;
  return { passed, failed: counted.length - passed, total: counted.length };
}

export function testsLabel(tests: TestResult[]): string {
  const { passed, total } = testCounts(tests);
  return total === 0 ? "Tests" : `Tests ${passed}/${total}`;
}

export function TestResultsList({ tests }: { tests: TestResult[] }) {
  if (tests.length === 0) {
    return (
      <p className="m-0 text-xs text-muted-foreground">
        No tests ran. Add <code className="font-mono">pm.test()</code> calls in a post-response script.
      </p>
    );
  }
  const { passed, failed } = testCounts(tests);
  return (
    <div className="flex flex-col gap-2">
      <div className="text-xs text-muted-foreground">
        <span className="font-medium text-ok">{passed} passed</span>
        {failed > 0 && <span className="font-medium text-destructive">, {failed} failed</span>}
      </div>
      <ul className="selectable m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
        {tests.map((test, index) => (
          <li key={index} className="flex items-start gap-2 rounded-md border border-border px-2 py-1.5">
            {test.skipped ? (
              <CircleSlash size={14} className="mt-0.5 flex-none text-muted-foreground" aria-label="skipped" />
            ) : test.passed ? (
              <CheckCircle2 size={14} className="mt-0.5 flex-none text-ok" aria-label="passed" />
            ) : (
              <XCircle size={14} className="mt-0.5 flex-none text-destructive" aria-label="failed" />
            )}
            <div className="min-w-0 flex-1">
              <div className="break-words">{test.name}</div>
              {test.error && <div className="font-mono text-xs break-words text-destructive">{test.error}</div>}
            </div>
            <span className="flex-none text-xs text-muted-foreground/70">{test.script}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const LEVEL_CLASS: Record<LogLine["level"], string> = {
  log: "",
  info: "text-primary",
  warn: "text-warn",
  error: "text-destructive",
};

export function ConsoleList({ logs, scriptErrors }: { logs: LogLine[]; scriptErrors: ScriptError[] }) {
  if (logs.length === 0 && scriptErrors.length === 0) {
    return (
      <p className="m-0 text-xs text-muted-foreground">
        Nothing was logged. <code className="font-mono">console.log()</code> in a script writes here.
      </p>
    );
  }
  return (
    <div className="selectable flex flex-col font-mono text-xs">
      {scriptErrors.map((error, index) => (
        <div key={`error-${index}`} className="flex gap-2 border-b border-border py-1 text-destructive">
          <span className="flex-none">✕</span>
          <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">
            {error.message}
            {error.line !== undefined && ` (line ${error.line})`}
          </span>
          <span className="flex-none text-muted-foreground/70">{error.script}</span>
        </div>
      ))}
      {logs.map((line, index) => (
        <div key={`log-${index}`} className={`flex gap-2 border-b border-border py-1 ${LEVEL_CLASS[line.level]}`}>
          <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{line.text}</span>
          <span className="flex-none text-muted-foreground/70">{line.script}</span>
        </div>
      ))}
    </div>
  );
}
