import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { Check, CloudOff, TriangleAlert } from 'lucide-react'
import { SplitNote } from '@/components/layout/SplitNote'
import { cn } from '@/lib/utils'

export type RefreshResult = 'fresh' | 'offline' | 'failed'
type Phase = 'idle' | 'pull' | 'ready' | 'busy' | RefreshResult

const WORDS: Record<Phase, string> = {
  idle: '', pull: 'Pull to refresh', ready: 'Let go to refresh', busy: 'Refreshing…', fresh: 'Up to date', offline: 'You’re offline', failed: 'Could not refresh',
}
/** How far the page has to come down, where it waits while refreshing, and the furthest it goes. */
const ENOUGH = 64
const FURTHEST = 130
/** Shorter than this and nobody sees what happened. */
const SHORTEST_MS = 700
const RESULT_MS = 900

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
/** The page follows the finger at first, and then less and less. */
const stretch = (distance: number) => FURTHEST * (1 - Math.exp(-distance / 150))

/**
 * The scrolling part of the app, which refreshes when it is pulled down at its top.
 * While a finger moves, only two style values change: drawing the page again for every step would make it lag behind.
 */
export function PullToRefresh({ onRefresh, onScroll, children, ref }: { onRefresh: () => Promise<RefreshResult>; onScroll?: (top: number) => void; children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  const area = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const refresh = useRef(onRefresh)
  useEffect(() => { refresh.current = onRefresh })
  useImperativeHandle(ref, () => scroller.current!)

  useEffect(() => {
    const box = scroller.current!
    let start: { x: number; y: number } | undefined
    let now: Phase = 'idle'
    let pulled = 0
    const show = (next: Phase) => { if (next !== now) { now = next; setPhase(next) } }
    const place = (y: number, follow: boolean) => {
      pulled = y
      const { style } = area.current!
      style.setProperty('--pull-y', `${y}px`)
      style.setProperty('--pull', String(Math.min(y / ENOUGH, 1)))
      area.current!.toggleAttribute('data-follow', follow)
    }

    const onStart = ({ touches, target }: TouchEvent) => {
      start = undefined
      const touch = touches[0]
      if (now !== 'idle' || touches.length !== 1 || !touch || box.scrollTop > 0) return
      // A list or a slider inside the page has its own use for this movement.
      for (let element = target as Element | null; element && element !== box; element = element.parentElement) if (element.scrollTop > 0 || element.hasAttribute('data-own-drag')) return
      start = { x: touch.clientX, y: touch.clientY }
    }
    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!start || !touch) return
      const down = touch.clientY - start.y
      if (now === 'idle') {
        const aside = Math.abs(touch.clientX - start.x)
        if (Math.max(Math.abs(down), aside) < 8) return
        // Scrolling the page, or a row that moves sideways.
        if (down < aside || box.scrollTop > 0) { start = undefined; return }
        start.y = touch.clientY
        show('pull')
        return
      }
      // Without this an iPhone stretches the page as well.
      if (event.cancelable) event.preventDefault()
      place(stretch(Math.max(down, 0)), true)
      show(pulled >= ENOUGH ? 'ready' : 'pull')
    }
    const onEnd = async () => {
      if (!start || now === 'idle') return
      start = undefined
      if (now !== 'ready') { place(0, false); show('idle'); return }
      place(ENOUGH, false)
      show('busy')
      const [result] = await Promise.all([refresh.current().catch((): RefreshResult => 'failed'), wait(SHORTEST_MS)])
      show(result)
      await wait(RESULT_MS)
      place(0, false)
      await wait(300)
      show('idle')
    }
    // Listening on the element itself leaves out touches in pop-ups, which React would report here too.
    box.addEventListener('touchstart', onStart, { passive: true })
    box.addEventListener('touchmove', onMove, { passive: false })
    box.addEventListener('touchend', onEnd)
    box.addEventListener('touchcancel', onEnd)
    return () => {
      box.removeEventListener('touchstart', onStart)
      box.removeEventListener('touchmove', onMove)
      box.removeEventListener('touchend', onEnd)
      box.removeEventListener('touchcancel', onEnd)
    }
  }, [])

  const finished = phase === 'fresh' || phase === 'offline' || phase === 'failed'
  return (
    <div ref={area} data-refresh={phase} className="pull-area relative flex h-full w-full flex-col overflow-hidden overscroll-y-none">
      <div className="pull-sign pointer-events-none absolute inset-x-0 top-0 z-50 flex h-16 items-center justify-center" aria-hidden="true">
        <span className={cn('flex h-11 items-center gap-2.5 rounded-full border border-border bg-popover pl-3 pr-4 text-sm font-semibold text-popover-foreground shadow-lg shadow-black/20', phase === 'idle' && 'invisible')}>
          <span className="grid h-7 w-8 place-items-center">
            {phase === 'fresh' ? <Check className="pull-result h-5 w-5 text-positive" strokeWidth={3} />
              : phase === 'offline' ? <CloudOff className="pull-result h-5 w-5 text-muted-foreground" />
                : phase === 'failed' ? <TriangleAlert className="pull-result h-5 w-5 text-warning" />
                  : <SplitNote state={phase === 'busy' ? 'busy' : 'pull'} className="w-8 text-primary" />}
          </span>
          {WORDS[phase]}
        </span>
      </div>
      {/* There from the start of the pull, because screen readers only read what changes in it. */}
      {phase !== 'idle' && <p role="status" className="sr-only">{phase === 'busy' || finished ? WORDS[phase] : ''}</p>}
      {/* "relative" keeps hidden fields inside this box. Otherwise focusing one, such as the photo of a bill, scrolls the clipped box around it and the page is gone. */}
      <div ref={scroller} data-page-scroll onScroll={event => onScroll?.(event.currentTarget.scrollTop)} className="pull-page relative h-full w-full flex-1 overflow-y-auto overscroll-y-contain">
        {children}
      </div>
    </div>
  )
}
