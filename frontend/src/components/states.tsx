import { CircleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ApiError } from "@/api";
import { cn } from "@/lib/utils";

/**
 * A failed load, with a way out. While the retry is in flight the button shows a spinner and
 * ignores further clicks, and the message stays put so the view doesn't flicker between
 * error and skeleton on a second failure.
 */
export function ErrorState({
  title,
  error,
  onRetry,
  retrying = false,
  align = "start",
  className,
}: {
  title: string;
  error?: ApiError;
  onRetry?: () => void;
  retrying?: boolean;
  align?: "start" | "center";
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col gap-3 text-sm",
        align === "center" ? "items-center text-center" : "items-start",
        className,
      )}
    >
      <div className={cn("flex gap-2.5", align === "center" && "flex-col items-center")}>
        <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
        <div className="min-w-0">
          <p className="font-medium">{title}</p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
            {error?.message ?? "Something went wrong"}.
          </p>
        </div>
      </div>
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          loading={retrying}
          onClick={onRetry}
          className={align === "start" ? "ml-[26px]" : undefined}
        >
          {retrying ? "Trying again…" : "Try again"}
        </Button>
      )}
    </div>
  );
}

/** Polite announcement for screen readers while a region loads; pair it with aria-hidden skeletons. */
export function LoadingLabel({ children }: { children: string }) {
  return (
    <span role="status" className="sr-only">
      {children}
    </span>
  );
}
