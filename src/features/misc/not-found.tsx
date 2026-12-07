import { Link } from "react-router-dom";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export function NotFoundPage() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <LogoMark className="size-9 text-muted-foreground" />
      <h1 className="text-md font-semibold">This page does not exist</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        The link may be out of date, or the room was closed.
      </p>
      <Button asChild variant="secondary" size="sm">
        <Link to="/">Back home</Link>
      </Button>
    </div>
  );
}
