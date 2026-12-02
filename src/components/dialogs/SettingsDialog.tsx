import { useEffect, useState, type ReactNode } from "react";
import { backend } from "../../backend";
import { stepZoom, ZOOM_MAX, ZOOM_MIN } from "../../lib/zoom";
import type { ProxySetting, Settings } from "../../model/types";
import { browserEngine, ENGINE_VERSION, selfTest } from "../../script/client";
import { useApp } from "../../store/app";
import { copyText } from "../ui/bits";
import { Modal } from "../ui/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/OptionSelect";
import { Switch } from "@/components/ui/switch";

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-4 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="font-medium">{title}</div>
        {hint && <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{hint}</div>}
      </div>
      <div className="flex flex-none items-center">{children}</div>
    </div>
  );
}

type EngineCheck = { state: "idle" } | { state: "running" } | { state: "ready"; ms: number } | { state: "failed"; message: string };

function engineCheckText(check: EngineCheck): string {
  switch (check.state) {
    case "idle":
      return "Runs pre-request and test scripts in a sandbox.";
    case "running":
      return "Testing…";
    case "ready":
      return `Ready: ${ENGINE_VERSION}, ${check.ms} ms.`;
    case "failed":
      return `Not working: ${check.message}`;
  }
}

function ScriptEngineRow() {
  const [check, setCheck] = useState<EngineCheck>({ state: "idle" });
  const run = async () => {
    setCheck({ state: "running" });
    try {
      setCheck({ state: "ready", ms: await selfTest(browserEngine()) });
    } catch (error) {
      setCheck({ state: "failed", message: error instanceof Error ? error.message : String(error) });
    }
  };
  return (
    <Row title="Script engine" hint={engineCheckText(check)}>
      <Button type="button" variant="outline" disabled={check.state === "running"} onClick={run}>
        Test
      </Button>
    </Row>
  );
}

export function SettingsDialog() {
  const settings = useApp((s) => s.settings);
  const app = useApp.getState();
  const [info, setInfo] = useState<{ version: string; dataDir: string } | null>(null);
  const [timeoutText, setTimeoutText] = useState(() => (settings.timeoutMs === 0 ? "" : String(settings.timeoutMs / 1000)));

  useEffect(() => {
    let alive = true;
    backend.appInfo().then(
      (value) => alive && setInfo(value),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);

  const set = (patch: Partial<Settings>) => app.updateSettings(patch);
  const proxyUrl = settings.proxy.mode === "custom" ? settings.proxy.url : "";

  return (
    <Modal
      title="Settings"
      onClose={app.closeDialog}
      width={600}
      footer={
        <Button type="button" onClick={app.closeDialog}>
          Done
        </Button>
      }
    >
      <div className="-my-3">
        <Row title="Theme">
          <OptionSelect<Settings["theme"]>
            ariaLabel="Theme"
            className="w-40"
            value={settings.theme}
            onChange={(theme) => set({ theme })}
            options={[
              { value: "system", label: "Match system" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
        </Row>

        <Row title="Zoom" hint="Ctrl/Cmd with + and − also zooms. Ctrl/Cmd+0 resets.">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Zoom out"
            disabled={settings.zoom <= ZOOM_MIN}
            onClick={() => set({ zoom: stepZoom(settings.zoom, -1) })}
          >
            −
          </Button>
          <span className="w-14 text-center tabular-nums" aria-live="polite">
            {Math.round(settings.zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Zoom in"
            disabled={settings.zoom >= ZOOM_MAX}
            onClick={() => set({ zoom: stepZoom(settings.zoom, 1) })}
          >
            +
          </Button>
          <Button type="button" variant="outline" size="sm" className="ml-2" disabled={settings.zoom === 1} onClick={() => set({ zoom: 1 })}>
            Reset
          </Button>
        </Row>

        <Row title="Request timeout" hint="Seconds to wait for a response. Leave empty to wait without a limit.">
          <Input
            className="w-24 text-right"
            aria-label="Request timeout in seconds"
            inputMode="decimal"
            placeholder="No limit"
            value={timeoutText}
            onChange={(e) => {
              const text = e.target.value.replace(/[^0-9.]/g, "");
              setTimeoutText(text);
              const seconds = Number(text);
              set({ timeoutMs: text !== "" && Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0 });
            }}
          />
          <span className="ml-2 text-xs text-muted-foreground">s</span>
        </Row>

        <Row title="Follow redirects" hint="Follow 3xx responses automatically, up to 10 in a row.">
          <Switch aria-label="Follow redirects" checked={settings.followRedirects} onCheckedChange={(followRedirects) => set({ followRedirects })} />
        </Row>

        <Row
          title="Verify SSL certificates"
          hint="Turn off to talk to servers with self-signed or expired certificates. Leave on for anything you do not control."
        >
          <Switch aria-label="Verify SSL certificates" checked={settings.verifySsl} onCheckedChange={(verifySsl) => set({ verifySsl })} />
        </Row>

        <Row
          title="Proxy"
          hint={
            settings.proxy.mode === "system"
              ? "Uses the HTTP_PROXY, HTTPS_PROXY and NO_PROXY environment variables, if set."
              : settings.proxy.mode === "none"
                ? "Requests always go straight to the server."
                : "For example http://127.0.0.1:8080 or socks5://127.0.0.1:1080."
          }
        >
          <div className="flex flex-col items-end gap-2">
            <OptionSelect<ProxySetting["mode"]>
              ariaLabel="Proxy"
              className="w-40"
              value={settings.proxy.mode}
              onChange={(mode) => set({ proxy: mode === "custom" ? { mode, url: proxyUrl } : { mode } })}
              options={[
                { value: "system", label: "System" },
                { value: "none", label: "No proxy" },
                { value: "custom", label: "Custom" },
              ]}
            />
            {settings.proxy.mode === "custom" && (
              <Input
                className="w-64 font-mono text-xs"
                aria-label="Proxy URL"
                placeholder="http://host:port"
                spellCheck={false}
                value={proxyUrl}
                onChange={(e) => set({ proxy: { mode: "custom", url: e.target.value } })}
              />
            )}
          </div>
        </Row>

        <Row title="Cookies" hint="Cookies set by servers are kept in memory until the app is closed, and sent back to the same site.">
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              try {
                await backend.clearCookies();
                app.toast("Cookies cleared.", "success");
              } catch (error) {
                app.toast(`Could not clear cookies: ${String(error)}`, "error");
              }
            }}
          >
            Clear cookies
          </Button>
        </Row>

        <ScriptEngineRow />

        <Row
          title="Your data"
          hint="Collections, environments and history are JSON files in this folder. Nothing is sent anywhere: the only network traffic is the requests you send."
        >
          <span />
        </Row>
        <div className="-mt-1 flex items-center gap-2 pb-3">
          <code className="selectable min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 font-mono text-xs" title={info?.dataDir}>
            {info?.dataDir ?? "…"}
          </code>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!info}
            onClick={async () => {
              if (info && (await copyText(info.dataDir))) app.toast("Copied the folder path.", "success");
            }}
          >
            Copy path
          </Button>
        </div>
        <div className="pb-3 text-xs text-muted-foreground/70">zman {info?.version ?? ""}</div>
      </div>
    </Modal>
  );
}
