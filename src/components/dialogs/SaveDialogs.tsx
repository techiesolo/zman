import { useState } from "react";
import { listFolders } from "../../lib/tree";
import { newCollection } from "../../model/factory";
import { tabTitle, useApp } from "../../store/app";
import { Modal } from "../ui/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/OptionSelect";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const NEW = "__new__";

export function SaveAsDialog({ tabId }: { tabId: string }) {
  const app = useApp.getState();
  const collections = useApp((s) => s.collections);
  const tab = useApp((s) => s.tabs.find((t) => t.id === tabId));
  const [name, setName] = useState(() => (tab ? tabTitle(app, tab) : ""));
  const [collectionId, setCollectionId] = useState(() => tab?.source?.collectionId ?? collections[0]?.id ?? NEW);
  const [folderId, setFolderId] = useState("");
  const [collectionName, setCollectionName] = useState("My Collection");

  if (!tab) return null;
  const collection = collections.find((c) => c.id === collectionId);
  const folders = collection ? listFolders(collection) : [];
  const valid = name.trim() !== "" && (collectionId !== NEW || collectionName.trim() !== "");

  const save = () => {
    if (!valid) return;
    const target = collectionId === NEW ? app.addCollection(newCollection(collectionName.trim())) : collectionId;
    const folder = folders.some((f) => f.id === folderId) ? folderId : null;
    app.saveTabAs(tabId, target, folder, name.trim());
    app.toggleExpanded(target, true);
    if (folder) app.toggleExpanded(folder, true);
    app.closeDialog();
    app.toast(`Saved “${name.trim()}”.`, "success");
  };

  return (
    <Modal
      title="Save request"
      onClose={app.closeDialog}
      width={440}
      footer={
        <>
          <Button type="button" variant="outline" onClick={app.closeDialog}>
            Cancel
          </Button>
          <Button type="submit" form="save-as" disabled={!valid}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="save-as"
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Request name</span>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Collection</span>
          <OptionSelect
            ariaLabel="Collection"
            className="w-full"
            value={collectionId}
            onChange={(id) => {
              setCollectionId(id);
              setFolderId("");
            }}
            options={[...collections.map((c) => ({ value: c.id, label: c.name })), { value: NEW, label: "+ New collection…" }]}
          />
        </label>
        {collectionId === NEW ? (
          <label>
            <span className="mb-1 block text-xs font-medium text-muted-foreground">New collection name</span>
            <Input value={collectionName} onChange={(e) => setCollectionName(e.target.value)} />
          </label>
        ) : (
          folders.length > 0 && (
            <label>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Folder</span>
              <OptionSelect
                ariaLabel="Folder"
                className="w-full"
                value={folderId}
                onChange={setFolderId}
                options={[
                  { value: "", label: "(top level)" },
                  ...folders.map((folder) => ({ value: folder.id, label: `${"\u00a0\u00a0".repeat(folder.depth)}${folder.name}` })),
                ]}
              />
            </label>
          )
        )}
      </form>
    </Modal>
  );
}

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm(): void;
}

export function ConfirmDialog({ title, message, confirmLabel, onConfirm }: ConfirmDialogProps) {
  const closeDialog = useApp((s) => s.closeDialog);
  return (
    <AlertDialog open onOpenChange={(open) => !open && closeDialog()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            autoFocus
            onClick={() => {
              closeDialog();
              onConfirm();
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
