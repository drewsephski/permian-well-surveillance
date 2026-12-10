import { cn } from "@/lib/utils"

/**
 * Placeholder for content that is loading. It fades in after a short delay, so a response that
 * arrives quickly never flashes a skeleton, then pulses until the content replaces it.
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn("skeleton rounded-md bg-muted", className)}
      {...props}
    />
  )
}

export { Skeleton }
