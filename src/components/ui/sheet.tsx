import type { ComponentPropsWithoutRef } from 'react'
import * as SheetPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { keepOpenForToasts } from '@/lib/toast-area'
import { cn } from '@/lib/utils'

export const Sheet = SheetPrimitive.Root
export const SheetTitle = SheetPrimitive.Title
export const SheetDescription = SheetPrimitive.Description

/** A rounded glass panel that floats at the left, with the page blurred behind it. The movement is in index.css. */
export function SheetContent({ className, children, ...props }: ComponentPropsWithoutRef<typeof SheetPrimitive.Content>) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay className="sheet-overlay fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" />
      <SheetPrimitive.Content className={cn('sheet-panel fixed z-50 flex flex-col overflow-hidden rounded-[1.75rem] border border-border bg-popover/90 text-popover-foreground shadow-2xl backdrop-blur-xl focus:outline-none', className)} onInteractOutside={keepOpenForToasts} {...props}>
        {children}
        <SheetPrimitive.Close className="absolute right-2.5 top-2.5 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-foreground/5 text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X aria-hidden="true" className="h-5 w-5" />
          <span className="sr-only">Close</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  )
}
