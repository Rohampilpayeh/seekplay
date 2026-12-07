import { cn } from "@/lib/utils";

export function PageContainer({
  children,
  className,
  wide,
}: {
  children: React.ReactNode;
  className?: string;
  wide?: boolean;
}) {
  return (
    <div className="h-full overflow-y-auto scrollbar-slim">
      <div
        className={cn(
          "mx-auto w-full px-6 py-6",
          wide ? "max-w-[1600px]" : "max-w-[1240px]",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function ContentSection({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-xl border border-border/80 bg-card", className)}>
      {children}
    </section>
  );
}
