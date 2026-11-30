import type { ReactNode } from "react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "./context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";

export type MenuEntry =
  | "separator"
  | {
      label: string;
      icon?: ReactNode;
      danger?: boolean;
      disabled?: boolean;
      onSelect(): void;
    };

/** The same entries can back a right-click menu and a "more" button. */
function entries(list: MenuEntry[], Item: typeof DropdownMenuItem, Separator: typeof DropdownMenuSeparator) {
  return list.map((entry, index) =>
    entry === "separator" ? (
      <Separator key={index} />
    ) : (
      <Item key={index} variant={entry.danger ? "destructive" : "default"} disabled={entry.disabled} onSelect={entry.onSelect}>
        {entry.icon && <span className="flex w-4 justify-center opacity-80">{entry.icon}</span>}
        {entry.label}
      </Item>
    ),
  );
}

interface DropdownProps {
  entries: MenuEntry[];
  align?: "start" | "end";
  /** The trigger; must be a single element that accepts a ref, such as a button. */
  children: ReactNode;
}

export function Dropdown({ entries: list, align = "start", children }: DropdownProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent className="w-auto min-w-44" align={align} sideOffset={4} onCloseAutoFocus={(e) => e.preventDefault()}>
        {entries(list, DropdownMenuItem, DropdownMenuSeparator)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function WithContextMenu({ entries: list, children }: { entries: MenuEntry[]; children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-44" onCloseAutoFocus={(e) => e.preventDefault()}>
        {entries(list, ContextMenuItem as typeof DropdownMenuItem, ContextMenuSeparator as typeof DropdownMenuSeparator)}
      </ContextMenuContent>
    </ContextMenu>
  );
}
