import type { ComponentProps, ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

interface TipProps extends Omit<ComponentProps<typeof TooltipTrigger>, "asChild"> {
  label: ReactNode;
  side?: ComponentProps<typeof TooltipContent>["side"];
}

export function Tip({ label, side, children, ...trigger }: TipProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild {...trigger}>
        {children}
      </TooltipTrigger>
      {label && <TooltipContent side={side}>{label}</TooltipContent>}
    </Tooltip>
  );
}
