import * as React from "react"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

/** The phone's own picker: it is the easiest one to use with a thumb. */
const Select = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(
  ({ className, children, ...props }, ref) => (
    <span className="relative block w-full min-w-0">
      <select ref={ref} className={cn("field cursor-pointer appearance-none truncate pr-10", className)} {...props}>{children}</select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  )
)
Select.displayName = "Select"

export { Select }
