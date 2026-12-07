import appIcon from "@/assets/app-icon.png";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <img
      src={appIcon}
      alt=""
      aria-hidden
      className={cn("size-7 shrink-0 rounded-[8px] object-cover", className)}
    />
  );
}

export function Logo({
  collapsed = false,
  className,
}: {
  collapsed?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark className="size-[30px]" />
      {!collapsed ? (
        <span className="text-md font-semibold tracking-[-0.02em] text-inherit">
          Seek<span className="text-highlight">Play</span>
        </span>
      ) : null}
    </div>
  );
}
