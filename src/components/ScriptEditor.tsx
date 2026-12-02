import { useState } from "react";
import type { Scripts } from "../model/types";
import { CodeEditor } from "./ui/CodeEditor";
import { Button } from "@/components/ui/button";

const SLOTS: { id: keyof Scripts; label: string; placeholder: string }[] = [
  {
    id: "pre",
    label: "Pre-request",
    placeholder: 'pm.request.headers.add({ key: "X-Request-Time", value: Date.now() });',
  },
  {
    id: "post",
    label: "Post-response",
    placeholder: 'pm.test("Status is 200", () => pm.response.to.have.status(200));\npm.environment.set("token", pm.response.json().token);',
  },
];

function firstFilled(scripts: Scripts): keyof Scripts {
  return scripts.pre.trim() === "" && scripts.post.trim() !== "" ? "post" : "pre";
}

export function ScriptEditor({ scripts, onChange, hint }: { scripts: Scripts; onChange(next: Scripts): void; hint: string }) {
  const [slot, setSlot] = useState<keyof Scripts>(() => firstFilled(scripts));
  const active = SLOTS.find((s) => s.id === slot)!;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-none flex-wrap items-center gap-1 px-3 pt-2 pb-1">
        {SLOTS.map((option) => (
          <Button
            key={option.id}
            type="button"
            size="sm"
            variant={slot === option.id ? "secondary" : "ghost"}
            aria-pressed={slot === option.id}
            onClick={() => setSlot(option.id)}
          >
            {option.label}
            {scripts[option.id].trim() !== "" && <span className="size-1.5 rounded-full bg-primary" aria-label="has a script" />}
          </Button>
        ))}
        <span className="ml-auto text-xs text-muted-foreground">{hint}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto border-t border-border">
        <CodeEditor
          key={slot}
          language="javascript"
          value={scripts[slot]}
          onChange={(code) => onChange({ ...scripts, [slot]: code })}
          placeholder={active.placeholder}
          ariaLabel={`${active.label} script`}
        />
      </div>
    </div>
  );
}
