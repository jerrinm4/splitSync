import type { ReactNode } from 'react'
import { Link, type LinkProps } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface PageHeaderProps {
  title: ReactNode
  description?: ReactNode
  /** Where the arrow goes. Left out on the main pages, which the tabs already reach. */
  back?: LinkProps & { label: string }
  /** For pages that go back to wherever the person came from. */
  onBack?: { label: string; go: () => void }
  children?: ReactNode
  className?: string
}

export function PageHeader({ title, description, back, onBack, children, className }: PageHeaderProps) {
  const { label, ...link } = back ?? { label: '' }
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-x-3 gap-y-3', className)}>
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {back && <Link {...link as LinkProps} aria-label={label} className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), '-ml-3')}><ArrowLeft /></Link>}
        {onBack && <Button type="button" variant="ghost" size="icon" aria-label={onBack.label} onClick={onBack.go} className="-ml-3"><ArrowLeft /></Button>}
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
          {description && <div className="mt-0.5 text-sm text-muted-foreground">{description}</div>}
        </div>
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  )
}

/** The name of one part of a page, with an optional link or button beside it. */
export function SectionTitle({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <h2 id={id} className="min-w-0 text-base font-bold tracking-tight max-[359px]:text-sm">{children}</h2>
      {action}
    </div>
  )
}
