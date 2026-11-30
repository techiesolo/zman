import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "./dialog";

interface ModalProps {
  title: string;
  onClose(): void;
  /** Width in pixels; the dialog never grows past the window. */
  width?: number;
  /** Fixed height for dialogs whose content scrolls or fills the space. */
  tall?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

export function Modal({ title, onClose, width = 520, tall = false, footer, children }: ModalProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="flex max-h-[88vh] max-w-[94vw] flex-col gap-0 p-0 sm:max-w-[94vw]"
        style={{ width, height: tall ? "min(640px, 88vh)" : undefined }}
      >
        <div className="flex flex-none items-center gap-2 border-b py-2 pr-2 pl-4">
          <DialogTitle className="m-0 min-w-0 flex-1 truncate text-sm font-semibold">{title}</DialogTitle>
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Close">
              <X />
            </Button>
          </DialogClose>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-auto p-4">{children}</div>
        {footer && <div className="flex flex-none items-center justify-end gap-2 border-t px-4 py-3">{footer}</div>}
      </DialogContent>
    </Dialog>
  );
}
