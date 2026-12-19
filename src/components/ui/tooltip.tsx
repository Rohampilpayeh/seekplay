import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";
import { isMobilePlatform } from "@/services/bridge";

export const TooltipProvider = TooltipPrimitive.Provider;

export function Tooltip({
  content,
  children,
  side = "bottom",
  shortcut,
  delay = 400,
}: {
  content: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  shortcut?: string;
  delay?: number;
}) {
  if (isMobilePlatform) return <>{children}</>;

  return (
    <TooltipPrimitive.Root delayDuration={delay}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className={cn(
            "z-[80] flex items-center gap-2 rounded-md border border-border bg-elevated px-2 py-1 text-xs font-medium text-foreground shadow-pop",
            "data-[state=delayed-open]:animate-fade-in",
          )}
        >
          {content}
          {shortcut ? <span className="text-2xs text-muted-foreground">{shortcut}</span> : null}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
