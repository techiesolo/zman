import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { useApp, type Toast } from "../../store/app";
import { Badge } from "./badge";
import { Button } from "./button";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

const METHOD_COLORS: Record<string, string> = {
  GET: "var(--m-get)",
  POST: "var(--m-post)",
  PUT: "var(--m-put)",
  PATCH: "var(--m-patch)",
  DELETE: "var(--m-delete)",
};

const METHOD_SHORT: Record<string, string> = { DELETE: "DEL", OPTIONS: "OPT", PATCH: "PATCH" };

export function methodColor(method: string): string {
  return METHOD_COLORS[method.toUpperCase()] ?? "var(--m-other)";
}

export function MethodBadge({ method, className = "" }: { method: string; className?: string }) {
  const upper = method.toUpperCase();
  return (
    <span
      className={`flex-none text-[10px] leading-none font-bold tracking-wide ${className}`}
      style={{ color: methodColor(upper) }}
    >
      {METHOD_SHORT[upper] ?? upper.slice(0, 6)}
    </span>
  );
}

export interface TabOption<T extends string> {
  id: T;
  label: string;
  /** A count, or true for a plain dot. */
  badge?: number | boolean;
}

interface TabStripProps<T extends string> {
  tabs: TabOption<T>[];
  active: T;
  onSelect(id: T): void;
  /** Controls placed at the right end of the strip. */
  children?: ReactNode;
  label: string;
}

export function TabStrip<T extends string>({ tabs, active, onSelect, children, label }: TabStripProps<T>) {
  return (
    <Tabs
      value={active}
      onValueChange={(id) => onSelect(id as T)}
      className="flex-none items-center gap-0 border-b px-2 data-horizontal:flex-row"
    >
      <TabsList variant="line" aria-label={label} className="p-0">
        {tabs.map((tab) => (
          <TabsTrigger key={tab.id} value={tab.id} className="px-2.5">
            {tab.label}
            {typeof tab.badge === "number" && tab.badge > 0 && (
              <Badge variant="secondary" className="h-4 px-1 text-2xs text-ok">
                {tab.badge}
              </Badge>
            )}
            {tab.badge === true && <span className="h-1.5 w-1.5 rounded-full bg-ok" />}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="flex-1" />
      {children}
    </Tabs>
  );
}

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useApp((s) => s.dismissToast);
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), toast.kind === "error" ? 9000 : 3500);
    return () => clearTimeout(timer);
  }, [toast.id, toast.kind, dismiss]);

  const icon =
    toast.kind === "error" ? (
      <AlertCircle size={16} className="text-destructive" />
    ) : toast.kind === "success" ? (
      <CheckCircle2 size={16} className="text-ok" />
    ) : (
      <Info size={16} className="text-muted-foreground" />
    );
  return (
    <div
      role={toast.kind === "error" ? "alert" : "status"}
      className="flex w-80 items-start gap-2 rounded-lg border bg-popover py-2 pr-1.5 pl-3 text-popover-foreground shadow-md"
    >
      <span className="mt-0.5 flex-none">{icon}</span>
      <span className="selectable min-w-0 flex-1 py-0.5 break-words">{toast.message}</span>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => dismiss(toast.id)}>
        <X />
      </Button>
    </div>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed right-3 bottom-3 z-[70] flex flex-col gap-2 [&>*]:pointer-events-auto">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  );
}

/** Copies text, falling back for webviews without the async clipboard API. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}
