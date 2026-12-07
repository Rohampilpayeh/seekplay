import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export function SettingsSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("overflow-hidden rounded-xl border border-border/80 bg-card", className)}
    >
      <div className="border-b border-border/70 px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description ? (
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className="px-4">{children}</div>
    </section>
  );
}

export function SettingDivider() {
  return <div className="h-px bg-border/60" />;
}

export function SettingFootnote({ children }: { children: React.ReactNode }) {
  return <p className="py-3 text-2xs leading-relaxed text-muted-foreground">{children}</p>;
}

export function ChoiceCard({
  selected,
  title,
  description,
  onClick,
  disabled,
  badge,
}: {
  selected: boolean;
  title: string;
  description: string;
  onClick: () => void;
  disabled?: boolean;
  badge?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        selected ? "border-accent/50 bg-accent/[0.06]" : "border-border hover:border-input",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
          selected ? "border-accent bg-accent" : "border-input",
        )}
      >
        {selected ? <Check className="size-2.5 text-accent-foreground" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-xs font-medium text-foreground">{title}</span>
          {badge ? (
            <span className="rounded border border-border px-1 text-[9px] uppercase tracking-wider text-muted-foreground">
              {badge}
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
          {description}
        </span>
      </span>
    </button>
  );
}
