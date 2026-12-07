import * as React from "react";
import * as AvatarPrimitive from "@radix-ui/react-avatar";
import { cn, initials } from "@/lib/utils";
import { localAssetUrl } from "@/lib/local-asset";

interface AvatarProps extends React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Root> {
  name: string;
  color?: string;
  src?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  showPresence?: boolean;
  online?: boolean;
}

const sizes = {
  xs: "size-5 text-[9px]",
  sm: "size-7 text-[10px]",
  md: "size-8 text-[11px]",
  lg: "size-10 text-xs",
  xl: "size-14 text-base",
};

export function Avatar({
  name,
  color = "#9685FF",
  src,
  size = "md",
  showPresence,
  online,
  className,
  ...props
}: AvatarProps) {
  const image = localAssetUrl(src);
  return (
    <span className="relative inline-flex shrink-0">
      <AvatarPrimitive.Root
        className={cn(
          "relative flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold text-white ring-1 ring-white/10",
          sizes[size],
          className,
        )}
        style={{ backgroundColor: color }}
        {...props}
      >
        {image ? (
          <AvatarPrimitive.Image src={image} alt={name} className="size-full object-cover" />
        ) : null}
        <AvatarPrimitive.Fallback className="flex size-full items-center justify-center tracking-wide">
          {initials(name) || "?"}
        </AvatarPrimitive.Fallback>
      </AvatarPrimitive.Root>
      {showPresence ? (
        <span
          className={cn(
            "absolute -bottom-px -right-px size-2.5 rounded-full border-2 border-card",
            online ? "bg-success" : "bg-muted-foreground/60",
          )}
        />
      ) : null}
    </span>
  );
}

export const AVATAR_COLORS = [
  "#5B91A3",
  "#3E7C6A",
  "#6C7BB0",
  "#B0725C",
  "#8A6BA8",
  "#4C8C9E",
  "#7A8A5C",
  "#B0846C",
  "#5F7D9E",
  "#6E8A84",
];

export function colorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length] ?? "#5B91A3";
}
