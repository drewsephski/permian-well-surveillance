import { LoaderCircleIcon } from "lucide-react"
import { cn } from "@/lib/utils"

/** Decorative by default: put the words next to it, or pass a label when it stands alone. */
function Spinner({ className, label, ...props }: React.ComponentProps<"svg"> & { label?: string }) {
  return (
    <LoaderCircleIcon
      data-slot="spinner"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("size-4 animate-spin motion-reduce:animate-[spin_2.5s_linear_infinite]", className)}
      {...props}
    />
  )
}

export { Spinner }
