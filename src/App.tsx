import { Download, Plus, Settings as SettingsIcon, SlidersHorizontal } from "lucide-react";
import { useEffect } from "react";
import { backend } from "./backend";
import { Dialogs } from "./components/dialogs/Dialogs";
import { RequestEditor } from "./components/RequestEditor";
import { ResponseViewer } from "./components/ResponseViewer";
import { Sidebar } from "./components/Sidebar";
import { TabBar } from "./components/TabBar";
import { Toasts } from "./components/ui/bits";
import { Split } from "./components/ui/Split";
import { useScopeVars, VarsContext } from "./components/vars";
import { zoomForKey } from "./lib/zoom";
import { useApp } from "./store/app";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { OptionSelect } from "@/components/ui/OptionSelect";
import { Tip } from "@/components/ui/tip";
import { TooltipProvider } from "@/components/ui/tooltip";

/** Applies the light or dark palette, following the system while the setting says so. */
function useTheme() {
  const theme = useApp((s) => s.settings.theme);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
    };
    apply();
    if (theme !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
}

function useZoom() {
  const ready = useApp((s) => s.ready);
  const zoom = useApp((s) => s.settings.zoom);
  useEffect(() => {
    if (!ready) return;
    backend.setZoom(zoom).catch((error: unknown) => {
      useApp.getState().toast(`Zoom failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    });
  }, [ready, zoom]);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const app = useApp.getState();
      const zoom = zoomForKey(event.key, event.code, app.settings.zoom);
      if (zoom !== null) {
        app.updateSettings({ zoom });
        event.preventDefault();
        return;
      }
      if (event.shiftKey) return;
      if (app.dialog) return;
      const tabId = app.activeTabId;
      switch (event.key.toLowerCase()) {
        case "enter":
          if (tabId) void app.send(tabId);
          break;
        case "s":
          if (tabId) app.saveTab(tabId);
          break;
        case "t":
          app.newTab();
          break;
        case "w":
          if (tabId) app.requestCloseTab(tabId);
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function TopBar() {
  const app = useApp.getState();
  const environments = useApp((s) => s.environments);
  const activeEnvId = useApp((s) => s.activeEnvId);
  const active = environments.find((e) => e.id === activeEnvId);

  return (
    <header className="flex h-10 flex-none items-center gap-2 border-b border-sidebar-border bg-sidebar px-3 text-sidebar-foreground">
      <span className="mr-2 text-sm font-semibold tracking-tight">zman</span>
      <Button type="button" variant="ghost" size="sm" onClick={() => app.newTab()}>
        <Plus size={14} /> New
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => app.openDialog({ type: "import" })}>
        <Download size={14} /> Import
      </Button>
      <div className="flex-1" />
      <OptionSelect
        ariaLabel="Active environment"
        size="sm"
        className="w-52 bg-background"
        value={active?.id ?? ""}
        onChange={(id) => app.setActiveEnv(id || null)}
        options={[{ value: "", label: "No environment" }, ...environments.map((e) => ({ value: e.id, label: e.name }))]}
      />
      <Tip label={active ? `Edit the variables of ${active.name}` : "Edit global variables"}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={active ? "Edit environment variables" : "Edit global variables"}
          onClick={() =>
            app.openDialog({ type: "variables", target: active ? { kind: "environment", id: active.id } : { kind: "globals" } })
          }
        >
          <SlidersHorizontal size={16} />
        </Button>
      </Tip>
      <Tip label="Settings">
        <Button type="button" variant="ghost" size="icon" aria-label="Settings" onClick={() => app.openDialog({ type: "settings" })}>
          <SettingsIcon size={16} />
        </Button>
      </Tip>
    </header>
  );
}

function Workspace() {
  const app = useApp.getState();
  const tab = useApp((s) => s.tabs.find((t) => t.id === s.activeTabId));
  const response = useApp((s) => s.layout.response);
  const vars = useScopeVars(tab?.source?.collectionId);

  if (!tab) {
    return (
      <Empty className="min-h-0 flex-1">
        <EmptyHeader>
          <EmptyTitle>No request is open</EmptyTitle>
          <EmptyDescription>Start a new request or bring in a Postman collection.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button type="button" onClick={() => app.newTab()}>
            <Plus size={14} /> New request
          </Button>
          <Button type="button" variant="outline" onClick={() => app.openDialog({ type: "import" })}>
            <Download size={14} /> Import from Postman
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <VarsContext.Provider value={vars}>
      <Split direction="column" fixed="second" unit="fraction" size={response} min={0.15} max={0.8} onResize={(size) => app.setLayout({ response: size })}>
        <RequestEditor key={tab.id} tabId={tab.id} />
        <ResponseViewer key={tab.id} tabId={tab.id} />
      </Split>
    </VarsContext.Provider>
  );
}

export function App() {
  const ready = useApp((s) => s.ready);
  const sidebar = useApp((s) => s.layout.sidebar);
  useTheme();
  useZoom();
  useShortcuts();

  if (!ready) return null;

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col bg-background text-foreground">
        <TopBar />
        <div className="flex min-h-0 flex-1">
          <Split direction="row" fixed="first" unit="px" size={sidebar} min={200} max={600} onResize={(size) => useApp.getState().setLayout({ sidebar: size })}>
            <Sidebar />
            <div className="flex h-full min-w-0 flex-col">
              <TabBar />
              <div className="flex min-h-0 flex-1 flex-col">
                <Workspace />
              </div>
            </div>
          </Split>
        </div>
        <Dialogs />
        <Toasts />
      </div>
    </TooltipProvider>
  );
}
