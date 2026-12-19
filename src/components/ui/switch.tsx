import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

export const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={cn(
      "peer group relative inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent data-[state=unchecked]:bg-[hsl(var(--input))]",
      // On touch screens the button is a 48x44 hit target while the 48x28 track is drawn by ::before.
      "mobile:h-11 mobile:w-12 mobile:border-0 mobile:bg-transparent mobile:data-[state=checked]:bg-transparent mobile:data-[state=unchecked]:bg-transparent",
      "mobile:before:pointer-events-none mobile:before:absolute mobile:before:left-0 mobile:before:top-1/2 mobile:before:block mobile:before:h-7 mobile:before:w-12 mobile:before:-translate-y-1/2 mobile:before:rounded-full mobile:before:transition-colors mobile:before:content-[''] mobile:data-[state=checked]:before:bg-accent mobile:data-[state=unchecked]:before:bg-[hsl(var(--input))]",
      className,
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb className="pointer-events-none relative z-10 block size-[16px] rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px] data-[state=unchecked]:translate-x-[3px] mobile:size-5 mobile:data-[state=checked]:translate-x-[24px] mobile:data-[state=unchecked]:translate-x-[4px]" />
  </SwitchPrimitive.Root>
));
Switch.displayName = "Switch";
