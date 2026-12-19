import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  useEffect(() => {
    // WebKit can preserve a stale scroll offset after onboarding or a window resize.
    // A different page should always start with its heading visible.
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [pathname]);

  return (
    <div ref={scrollRef} className="h-full min-h-0 overflow-x-hidden overflow-y-auto [overflow-anchor:none] scrollbar-slim">
      <div
        className={cn(
          "mx-auto w-full px-4 py-4 lg:px-6 lg:py-6",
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
