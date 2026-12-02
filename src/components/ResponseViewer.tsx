import { AlertTriangle, Copy, Download, FileQuestion, Loader2, SendHorizontal, ShieldAlert, WrapText, XCircle } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { backend } from "../backend";
import {
  contentKind,
  formatBytes,
  formatDuration,
  headerValue,
  parseSetCookies,
  prettyJson,
  statusClass,
  type ContentKind,
} from "../lib/format";
import type { HttpError, HttpResponseData } from "../model/types";
import { IDLE, useApp } from "../store/app";
import { ConsoleList, TestResultsList, testsLabel, type ScriptOutputView } from "./ScriptResults";
import { copyText, TabStrip, type TabOption } from "./ui/bits";
import { CodeEditor, type CodeLanguage } from "./ui/CodeEditor";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tip";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Kbd, KbdGroup } from "@/components/ui/kbd";

type Section = "body" | "headers" | "cookies" | "tests" | "console";
type BodyView = "pretty" | "raw" | "preview";

const STATUS_COLOR: Record<ReturnType<typeof statusClass>, string> = {
  ok: "text-ok",
  info: "text-muted-foreground",
  redirect: "text-warn",
  client: "text-destructive",
  server: "text-destructive",
};

const ERROR_TITLE: Record<HttpError["kind"], string> = {
  cancelled: "Request cancelled",
  timeout: "The request timed out",
  connect: "Could not connect",
  tls: "TLS / certificate problem",
  invalidRequest: "The request is not valid",
  file: "Could not read a file",
  tooLarge: "The response is too large",
  other: "Could not send the request",
};

/** The part of an error message that says more than the title above it. */
function errorDetail(kind: HttpError["kind"], message: string): string {
  if (kind === "cancelled") return "";
  const title = ERROR_TITLE[kind].toLowerCase();
  const text = message.trim();
  if (!text.toLowerCase().startsWith(title)) return text;
  return text.slice(title.length).replace(/^[\s:.]+/, "");
}

const EXTENSION: Record<ContentKind, string> = {
  json: ".json",
  xml: ".xml",
  html: ".html",
  javascript: ".js",
  image: "",
  text: ".txt",
  binary: "",
};

/** Blocks scripts and every network load inside the HTML preview. */
const PREVIEW_CSP =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">";

function fileNameFor(response: HttpResponseData, kind: ContentKind): string {
  let base = "response";
  try {
    const last = new URL(response.finalUrl).pathname.split("/").filter(Boolean).pop();
    if (last) base = decodeURIComponent(last).replace(/[^\w.-]+/g, "_") || base;
  } catch {
    // Keep the default name.
  }
  return /\.[A-Za-z0-9]{1,8}$/.test(base) ? base : base + EXTENSION[kind];
}

function Elapsed() {
  const [start] = useState(() => performance.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(timer);
  }, []);
  return <>{((now - start) / 1000).toFixed(1)} s</>;
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">{children}</div>;
}

export function ResponseViewer({ tabId }: { tabId: string }) {
  const runtime = useApp((s) => s.runtime[tabId] ?? IDLE);
  const collectionId = useApp((s) => s.tabs.find((t) => t.id === tabId)?.source?.collectionId);
  const app = useApp.getState();
  const { response, error, sending, warnings, tests, logs, scriptErrors, scriptsSkipped } = runtime;
  const scripts = useMemo<ScriptOutputView>(() => ({ tests, logs, scriptErrors }), [tests, logs, scriptErrors]);
  const hasScriptOutput = logs.length > 0 || scriptErrors.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col border-t border-border">
      {!sending && scriptsSkipped && (
        <div className="flex flex-none items-center gap-2 border-b border-border bg-warn-soft px-3 py-1.5 text-xs">
          <ShieldAlert size={14} className="flex-none text-warn" />
          <span className="min-w-0 flex-1">Scripts did not run: this collection is not trusted.</span>
          {collectionId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => app.openDialog({ type: "collection", collectionId, folderId: null })}
            >
              Collection settings
            </Button>
          )}
        </div>
      )}
      {!sending && scriptErrors.length > 0 && (
        <div className="flex flex-none items-start gap-2 border-b border-border bg-warn-soft px-3 py-1.5 text-xs">
          <XCircle size={14} className="mt-px flex-none text-destructive" />
          <div className="selectable min-w-0 flex-1">
            {scriptErrors.length === 1 ? "A script failed" : `${scriptErrors.length} scripts failed`}: {scriptErrors[0]!.script} —{" "}
            {scriptErrors[0]!.message}
          </div>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="flex flex-none items-start gap-2 border-b border-border bg-warn-soft px-3 py-1.5 text-xs">
          <AlertTriangle size={14} className="mt-px flex-none text-warn" />
          <div className="selectable min-w-0 flex-1">
            {warnings.map((warning, index) => (
              <div key={index}>{warning}</div>
            ))}
          </div>
        </div>
      )}
      <div className="min-h-0 flex-1">
        {sending ? (
          <Centered>
            <Loader2 size={22} className="spin text-primary" />
            <div>
              Sending request… <Elapsed />
            </div>
            <Button type="button" variant="outline" size="sm" className="mt-1" onClick={() => app.cancel(tabId)}>
              Cancel
            </Button>
          </Centered>
        ) : error ? (
          <Centered>
            {error.kind === "cancelled" ? <XCircle size={26} className="text-muted-foreground/70" /> : <XCircle size={26} className="text-destructive" />}
            <div className="text-sm font-semibold text-foreground">{ERROR_TITLE[error.kind]}</div>
            {errorDetail(error.kind, error.message) && (
              <div className="selectable max-w-xl font-mono text-xs leading-relaxed break-words">{errorDetail(error.kind, error.message)}</div>
            )}
            {error.kind === "tls" && (
              <Button type="button" variant="outline" size="sm" className="mt-1" onClick={() => app.openDialog({ type: "settings" })}>
                Open settings to turn off SSL verification
              </Button>
            )}
            {error.kind === "timeout" && (
              <Button type="button" variant="outline" size="sm" className="mt-1" onClick={() => app.openDialog({ type: "settings" })}>
                Change the timeout in settings
              </Button>
            )}
            {!backend.native && error.kind !== "cancelled" && (
              <div className="max-w-md text-xs text-muted-foreground/70">
                You are running in a browser, where requests are limited by CORS. The desktop app does not have this limit.
              </div>
            )}
            {hasScriptOutput && (
              <div className="mt-3 max-h-48 w-full max-w-2xl overflow-auto rounded-md border border-border p-2 text-left">
                <ConsoleList logs={logs} scriptErrors={scriptErrors} />
              </div>
            )}
          </Centered>
        ) : response ? (
          <ResponseContent response={response} scripts={scripts} />
        ) : (
          <Centered>
            <SendHorizontal size={26} className="text-muted-foreground/70" />
            <div>Send the request to see the response here.</div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground/70">
              <KbdGroup>
                <Kbd>Ctrl</Kbd>
                <Kbd>Enter</Kbd>
              </KbdGroup>
              sends from anywhere in the tab.
            </div>
          </Centered>
        )}
      </div>
    </div>
  );
}

export function ResponseContent({ response, scripts }: { response: HttpResponseData; scripts: ScriptOutputView }) {
  const toast = useApp((s) => s.toast);
  const [section, setSection] = useState<Section>("body");
  const [view, setView] = useState<BodyView>("pretty");
  const [wrap, setWrap] = useState(true);

  const contentType = headerValue(response.headers, "content-type");
  const kind = contentKind(contentType, response.body.kind === "text");
  const text = response.body.kind === "text" ? response.body.text : null;
  const cookies = useMemo(() => parseSetCookies(response.headers), [response.headers]);
  const pretty = useMemo(() => (kind === "json" && text !== null ? prettyJson(text) : null), [kind, text]);

  const canPreview = kind === "html" || kind === "image";
  const views: BodyView[] = text !== null ? (canPreview ? ["pretty", "raw", "preview"] : ["pretty", "raw"]) : [];
  const shown: BodyView = kind === "image" ? "preview" : views.includes(view) ? view : "pretty";
  const language: CodeLanguage = kind === "image" || kind === "binary" ? "text" : kind;

  const sections: TabOption<Section>[] = [
    { id: "body", label: "Body" },
    { id: "headers", label: "Headers", badge: response.headers.length },
    { id: "cookies", label: "Cookies", badge: cookies.length },
    { id: "tests", label: testsLabel(scripts.tests), badge: scripts.tests.some((t) => !t.passed) },
    { id: "console", label: "Console", badge: scripts.logs.length + scripts.scriptErrors.length },
  ];

  const save = async () => {
    try {
      const path = await backend.saveResponseBody(fileNameFor(response, kind), response.body);
      if (path) toast(`Saved to ${path}`, "success");
    } catch (error) {
      toast(`Could not save the response: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TabStrip label="Response sections" tabs={sections} active={section} onSelect={(id) => setSection(id)}>
        <div className="flex items-center gap-3 text-xs">
          <span className={`font-semibold ${STATUS_COLOR[statusClass(response.status)]}`} title={response.httpVersion}>
            {response.status} {response.statusText}
          </span>
          <span className="text-muted-foreground" title="Time until the whole response was received">
            {formatDuration(response.timeMs)}
          </span>
          <span className="text-muted-foreground" title="Size of the response body">
            {formatBytes(response.sizeBytes)}
          </span>
          <span className="flex items-center">
            {text !== null && (
              <Tip label="Copy body">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Copy body"
                  onClick={async () => {
                    const ok = await copyText(shown === "pretty" && pretty !== null ? pretty : text);
                    toast(ok ? "Copied the response body." : "Could not copy to the clipboard.", ok ? "success" : "error");
                  }}
                >
                  <Copy size={14} />
                </Button>
              </Tip>
            )}
            <Tip label="Save to file">
              <Button type="button" variant="ghost" size="icon" aria-label="Save response to file" onClick={() => void save()}>
                <Download size={14} />
              </Button>
            </Tip>
          </span>
        </div>
      </TabStrip>

      {section === "body" && (
        <div className="flex min-h-0 flex-1 flex-col">
          {views.length > 0 && (
            <div className="flex flex-none items-center gap-1 px-2 py-1">
              <Tabs value={shown} onValueChange={(option) => setView(option as BodyView)}>
                <TabsList aria-label="Body view" className="group-data-horizontal/tabs:h-7">
                  {views.map((option) => (
                    <TabsTrigger key={option} value={option} className="px-2.5 text-xs capitalize">
                      {option}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <span className="ml-1 text-xs text-muted-foreground/70">{contentType?.split(";")[0] ?? "no content type"}</span>
              <span className="flex-1" />
              {shown !== "preview" && (
                <Tip label="Wrap long lines">
                  <Button
                    type="button"
                    variant={wrap ? "secondary" : "ghost"}
                    size="icon"
                    aria-label="Wrap long lines"
                    aria-pressed={wrap}
                    onClick={() => setWrap(!wrap)}
                  >
                    <WrapText size={14} />
                  </Button>
                </Tip>
              )}
            </div>
          )}

          <div className="min-h-0 flex-1 border-t border-border">
            {response.sizeBytes === 0 ? (
              <Centered>
                <div className="text-xs">The response has no body.</div>
              </Centered>
            ) : kind === "image" && contentType ? (
              <div className="flex h-full items-center justify-center overflow-auto p-4">
                <img
                  alt="Response"
                  className="max-h-full max-w-full object-contain"
                  src={
                    response.body.kind === "base64"
                      ? `data:${contentType.split(";")[0]};base64,${response.body.data}`
                      : `data:${contentType.split(";")[0]},${encodeURIComponent(response.body.text)}`
                  }
                />
              </div>
            ) : text === null ? (
              <Centered>
                <FileQuestion size={26} className="text-muted-foreground/70" />
                <div>
                  Binary response ({formatBytes(response.sizeBytes)}
                  {contentType ? `, ${contentType.split(";")[0]}` : ""}) cannot be shown as text.
                </div>
                <Button type="button" variant="outline" size="sm" className="mt-1" onClick={() => void save()}>
                  <Download size={13} /> Save to file
                </Button>
              </Centered>
            ) : shown === "preview" ? (
              <iframe title="Response preview" sandbox="" className="h-full w-full border-0 bg-white" srcDoc={PREVIEW_CSP + text} />
            ) : (
              <CodeEditor
                ariaLabel="Response body"
                readOnly
                wrap={wrap}
                language={shown === "pretty" ? language : "text"}
                value={shown === "pretty" && pretty !== null ? pretty : text}
              />
            )}
          </div>
        </div>
      )}

      {section === "headers" && (
        <div className="min-h-0 flex-1 overflow-auto p-3">
          <Table className="selectable text-[12.5px]">
            <TableBody>
              {response.headers.map(([name, value], index) => (
                <TableRow key={index} className="hover:bg-transparent">
                  <TableHead scope="row" className="h-auto w-1/3 py-1.5 pr-3 pl-0 align-top font-medium whitespace-normal text-muted-foreground">
                    {name}
                  </TableHead>
                  <TableCell className="py-1.5 pl-0 align-top font-mono break-all whitespace-normal">{value}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {section === "tests" && (
        <div className="min-h-0 flex-1 overflow-auto p-3">
          <TestResultsList tests={scripts.tests} />
        </div>
      )}

      {section === "console" && (
        <div className="min-h-0 flex-1 overflow-auto p-3">
          <ConsoleList logs={scripts.logs} scriptErrors={scripts.scriptErrors} />
        </div>
      )}

      {section === "cookies" && (
        <div className="min-h-0 flex-1 overflow-auto p-3">
          {cookies.length === 0 ? (
            <p className="m-0 text-xs text-muted-foreground">The response did not set any cookies.</p>
          ) : (
            <Table className="selectable text-[12.5px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {["Name", "Value", "Domain", "Path", "Expires", "Flags"].map((heading) => (
                    <TableHead key={heading} className="h-auto py-1.5 pr-3 pl-0 text-xs font-medium text-muted-foreground">
                      {heading}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {cookies.map((cookie, index) => (
                  <TableRow key={index} className="hover:bg-transparent">
                    <TableCell className="py-1.5 pr-3 pl-0 align-top font-medium whitespace-normal">{cookie.name}</TableCell>
                    <TableCell className="py-1.5 pr-3 pl-0 align-top font-mono break-all whitespace-normal">{cookie.value}</TableCell>
                    <TableCell className="py-1.5 pr-3 pl-0 align-top whitespace-normal">{cookie.attributes.domain ?? ""}</TableCell>
                    <TableCell className="py-1.5 pr-3 pl-0 align-top whitespace-normal">{cookie.attributes.path ?? ""}</TableCell>
                    <TableCell className="py-1.5 pr-3 pl-0 align-top whitespace-normal">{cookie.attributes.expires ?? cookie.attributes["max-age"] ?? "Session"}</TableCell>
                    <TableCell className="py-1.5 pl-0 align-top whitespace-normal">
                      {["secure", "httponly", "samesite"]
                        .filter((flag) => cookie.attributes[flag] !== undefined)
                        .map((flag) => (flag === "samesite" ? `SameSite=${cookie.attributes[flag]}` : flag === "httponly" ? "HttpOnly" : "Secure"))
                        .join(", ")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}
    </div>
  );
}
