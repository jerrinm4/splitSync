import { cn } from '@/lib/utils'

/** The app icon. scripts/icons.mjs makes every other size from the same file. */
export const BrandMark = ({ className }: { className?: string }) => <img src="/icons/logo.svg" alt="" width={32} height={32} className={cn('h-8 w-8 shrink-0 rounded-[24%]', className)} />
