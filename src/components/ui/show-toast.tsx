import { CircleAlert, Check, Info, LoaderCircle } from 'lucide-react'
import { sileo } from 'sileo'
import { buttonVariants } from '@/components/ui/button'
import type { ToastOptions } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'

const LOOK = {
  default: { type: 'success', icon: <Check aria-hidden="true" className="h-4 w-4" />, title: 'Done' },
  destructive: { type: 'error', icon: <CircleAlert aria-hidden="true" className="h-4 w-4" />, title: 'That did not work' },
  info: { type: 'info', icon: <Info aria-hidden="true" className="h-4 w-4" />, title: 'Good to know' },
  loading: { type: 'action', icon: <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />, title: 'Working' },
} as const

/** Titles stay on one line. A longer one moves below a short one. */
const TITLE_MAX = 34
const DAY_MS = 86_400_000
const OPEN_AFTER_MS = 150
const CLOSE_BEFORE_END_MS = 500

/** The message shown now, apart from one that waits for an answer. A new one takes its place, so they do not pile up. */
let last: { id: string; undoUntil: number } | undefined

export function showToast({ id = 'message', title, description, variant = 'default', actions, duration, minor }: ToastOptions) {
  if (minor && last && last.undoUntil > Date.now()) return
  const look = LOOK[variant]
  const short = title.length <= TITLE_MAX
  const text = short ? description : <><span className="block">{title}</span>{description && <span className="block opacity-80">{description}</span>}</>
  // Errors and messages with more to read stay longer.
  const time = duration === null ? DAY_MS : duration ?? (variant === 'destructive' ? 9000 : text || actions ? 7000 : 4000)
  const options = {
    id,
    // Below the bar at the top of a phone, so a message never covers Add, Save or the tabs. In the corner of a larger screen.
    // Given with every message, because Sileo uses its own place and colour for one that comes while it is still starting.
    position: window.matchMedia('(min-width: 768px)').matches ? 'top-right' : 'top-center',
    fill: 'hsl(var(--toast))',
    type: look.type,
    icon: look.icon,
    title: short ? title : look.title,
    duration: time,
    autopilot: { expand: OPEN_AFTER_MS, collapse: Math.max(OPEN_AFTER_MS, time - CLOSE_BEFORE_END_MS) },
    description: text || actions ? (
      // One button fits beside the text. Two go below it.
      <span className={cn('flex gap-3', actions && actions.length > 1 ? 'flex-col' : 'items-center justify-between')}>
        <span className="min-w-0">{text}</span>
        {actions && (
          // The message itself listens for swipes, which would swallow a tap on these.
          <span className="flex shrink-0 gap-2" onPointerDown={event => event.stopPropagation()}>
            {actions.map(({ label, onClick, quiet }) => (
              <button key={label} type="button" className={cn(buttonVariants({ size: 'sm' }), 'h-11 px-5 md:h-9', actions.length > 1 && 'flex-1', quiet && 'bg-foreground/10 text-foreground hover:bg-foreground/20')} onClick={() => { sileo.dismiss(id); onClick() }}>{label}</button>
            ))}
          </span>
        )}
      </span>
    ) : undefined,
  } as const
  const waits = duration === null && actions
  if (last && last.id !== id && !waits) sileo.dismiss(last.id)
  if (!waits) last = { id, undoUntil: actions ? Date.now() + time : 0 }
  else if (last?.id === id) last = undefined
  sileo.show(options)
}

export const dismissToast = (id: string) => sileo.dismiss(id)
