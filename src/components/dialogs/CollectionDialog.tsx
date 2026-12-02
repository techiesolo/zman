import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { effectiveAuth } from "../../lib/buildRequest";
import { collectionScope } from "../../lib/localValues";
import { locate } from "../../lib/tree";
import { emptyScripts, hasScripts, kv } from "../../model/factory";
import type { Auth, Scripts } from "../../model/types";
import { useApp } from "../../store/app";
import { AuthEditor } from "../AuthEditor";
import { ScriptEditor } from "../ScriptEditor";
import { TabStrip, type TabOption } from "../ui/bits";
import { KVTable } from "../ui/KVTable";
import { Modal } from "../ui/Modal";
import { useScopeVars, VarsContext } from "../vars";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

type Section = "general" | "auth" | "variables" | "scripts";

/** Name, description, authorization and (for collections) variables of a collection or folder. */
export function CollectionDialog({ collectionId, folderId }: { collectionId: string; folderId: string | null }) {
  const app = useApp.getState();
  const collection = useApp((s) => s.collections.find((c) => c.id === collectionId));
  const vars = useScopeVars(collectionId);
  const current = useApp((s) => s.local.values[collectionScope(collectionId)]);
  const [section, setSection] = useState<Section>("auth");

  if (!collection) return null;
  const found = folderId ? locate(collection, folderId) : null;
  const folder = found?.item.type === "folder" ? found.item : null;
  if (folderId && !folder) return null;
  const target = folder ?? collection;

  const patch = (recipe: (target: { name: string; description?: string; auth: Auth; scripts?: Scripts }) => void) => {
    if (folder) app.updateItem({ collectionId, itemId: folder.id }, (item) => recipe(item as typeof folder));
    else app.updateCollection(collectionId, recipe);
  };

  const sections: TabOption<Section>[] = [
    { id: "auth", label: "Authorization", badge: target.auth.type !== "none" && target.auth.type !== "inherit" },
    ...(folder ? [] : [{ id: "variables" as const, label: "Variables", badge: collection.variables.length }]),
    { id: "scripts", label: "Scripts", badge: hasScripts(target.scripts) },
    { id: "general", label: "General" },
  ];
  const inherited = folder ? effectiveAuth({ type: "inherit" }, found?.ancestors ?? [], collection) : undefined;

  return (
    <Modal
      title={folder ? `Folder: ${folder.name}` : `Collection: ${collection.name}`}
      onClose={app.closeDialog}
      width={720}
      tall
      footer={
        <Button type="button" onClick={app.closeDialog}>
          Done
        </Button>
      }
    >
      <VarsContext.Provider value={vars}>
        <div className="-mx-4 -mt-4 mb-4">
          <TabStrip label="Sections" tabs={sections} active={section} onSelect={(id) => setSection(id)} />
        </div>

        {section === "auth" && (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              Requests {folder ? "in this folder" : "in this collection"} whose authorization is “Inherit from parent” use
              these settings.
            </p>
            <AuthEditor
              auth={target.auth}
              onChange={(auth) => patch((t) => void (t.auth = auth))}
              allowInherit={folder !== null}
              inherited={inherited && { auth: inherited.auth, from: inherited.inheritedFrom }}
            />
          </div>
        )}

        {section === "variables" && !folder && (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              Collection variables are available to every request in this collection. The active environment overrides
              a collection variable with the same name.
            </p>
            <VarsContext.Provider value={null}>
              <KVTable
                ariaLabel="Collection variables"
                rows={collection.variables}
                onChange={(rows) => app.updateCollection(collectionId, (c) => void (c.variables = rows))}
                make={(id) => ({ ...kv(), id })}
                keyLabel="Variable"
                valueLabel="Shared value"
                variablesInKey={false}
                current={{ values: current, onChange: (id, value) => app.setLocalValue(collectionScope(collectionId), id, value) }}
              />
            </VarsContext.Provider>
          </div>
        )}

        {section === "scripts" && (
          <div className="-mx-4 -mb-4 flex h-[420px] flex-col">
            <ScriptEditor
              scripts={target.scripts ?? emptyScripts()}
              onChange={(scripts) => patch((t) => void (t.scripts = hasScripts(scripts) ? scripts : undefined))}
              hint={`Runs for every request ${folder ? "in this folder" : "in this collection"}.`}
            />
          </div>
        )}

        {section === "general" && (
          <div className="flex flex-col gap-3">
            <label>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Name</span>
              <Input value={target.name} onChange={(e) => patch((t) => void (t.name = e.target.value))} />
            </label>
            <label>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Description</span>
              <Textarea
                className="min-h-32"
                value={target.description ?? ""}
                onChange={(e) => patch((t) => void (t.description = e.target.value || undefined))}
              />
            </label>
            {!folder && (
              <label className="flex items-start gap-3 rounded-md border border-border px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">Trusted to run scripts</span>
                  <span className="block text-xs leading-relaxed text-muted-foreground">
                    Scripts in this collection and its folders run without asking. Imported collections start untrusted.
                  </span>
                </span>
                <Switch
                  aria-label="Trusted to run scripts"
                  checked={collection.trusted === true}
                  onCheckedChange={(trusted) => app.updateCollection(collectionId, (c) => void (c.trusted = trusted))}
                />
              </label>
            )}
            {hasScripts(target.scripts) && !collection.trusted && (
              <p className="m-0 flex items-start gap-2 rounded-md bg-warn-soft px-3 py-2 text-xs leading-relaxed">
                <AlertTriangle size={14} className="mt-0.5 flex-none text-warn" />
                <span>
                  This {folder ? "folder" : "collection"} has scripts. They run only after you trust the collection.
                </span>
              </p>
            )}
          </div>
        )}
      </VarsContext.Provider>
    </Modal>
  );
}
