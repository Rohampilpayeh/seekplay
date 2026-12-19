import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[background-color,border-color,color,box-shadow] duration-150 disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-accent-strong text-accent-foreground font-semibold shadow-[0_1px_0_0_hsl(0_0%_100%/0.14)_inset] hover:bg-[hsl(var(--accent-strong)/0.9)] active:bg-[hsl(var(--accent-strong)/0.82)]",
        secondary:
          "border border-border bg-elevated text-foreground hover:border-input hover:bg-[hsl(var(--elevated)/0.7)]",
        outline: "border border-border bg-transparent text-foreground hover:bg-elevated",
        ghost: "text-muted-foreground hover:bg-elevated hover:text-foreground",
        subtle: "bg-[hsl(var(--muted))] text-foreground hover:bg-elevated",
        danger: "bg-danger/12 text-danger hover:bg-danger/20 border border-danger/25",
        link: "text-accent underline-offset-4 hover:underline",
      },
      size: {
        xs: "h-7 px-2 text-xs [&_svg]:size-3.5 mobile:h-10 mobile:px-3 mobile:text-sm",
        sm: "h-8 px-3 text-xs [&_svg]:size-4 mobile:h-10",
        md: "h-9 px-3.5 [&_svg]:size-4 mobile:h-10",
        lg: "h-10 px-4 text-md [&_svg]:size-[18px] mobile:h-11",
        icon: "size-9 [&_svg]:size-4 mobile:size-10",
        "icon-sm": "size-8 [&_svg]:size-4 mobile:size-10",
        "icon-xs": "size-7 [&_svg]:size-3.5 mobile:size-10",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading, children, disabled, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        disabled={disabled || loading}
        {...props}
      >
        {loading ? <Loader2 className="animate-spin" /> : null}
        {children}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { buttonVariants };
