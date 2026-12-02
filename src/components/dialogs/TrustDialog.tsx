import { ShieldAlert } from "lucide-react";
import { resolveTrust, useApp } from "../../store/app";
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

export function TrustDialog({ dialogKey, collectionId, sources }: { dialogKey: string; collectionId: string | null; sources: string[] }) {
  const name = useApp((s) => s.collections.find((c) => c.id === collectionId)?.name);
  return (
    <AlertDialog open onOpenChange={(open) => !open && resolveTrust(dialogKey, "skip")}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <ShieldAlert size={18} className="text-warn" /> {name ? `Run scripts from “${name}”?` : "Run scripts from an untrusted collection?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            These scripts run before or after the request. They cannot reach your files or the network, but they can
            read and change your variables, including tokens, and those values are then sent with your requests. Run
            them only if you trust where this collection came from.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="m-0 list-disc pl-5 text-sm">
          {sources.map((source) => (
            <li key={source}>{source}</li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => resolveTrust(dialogKey, "skip")}>Send without scripts</AlertDialogCancel>
          <AlertDialogAction autoFocus onClick={() => resolveTrust(dialogKey, "trust")}>
            Trust and run
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
