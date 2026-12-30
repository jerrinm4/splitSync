import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { letterStops, personRowId } from '@/lib/letters'
import { cn } from '@/lib/utils'

const HIDE_AFTER_MS = 1500
/** From the top of the page: a person above this line counts as read. */
const READING_LINE = 90
/** It shows once the list has come up this far. Before that it would lie on the buttons above the list. */
const LIST_LINE = 150
const JUMP_MS = 300

interface Person { id: string; name: string }
// Beside the page, not in it, so it stands still while the page scrolls.
const mainArea = () => document.getElementById('main-content')
const never = () => () => {}

/**
 * The letters along the right edge. Sliding a thumb over them jumps through a long list of names.
 * It shows while the list moves or a thumb is on it, and then gets out of the way.
 */
export function LetterSlider({ people, onLetter }: { people: Person[]; onLetter: (letter: string | undefined) => void }) {
  const stops = useMemo(() => letterStops(people), [people])
  const main = useSyncExternalStore(never, mainArea)
  const [shown, setShown] = useState(false)
  const [holding, setHolding] = useState(false)
  const [at, setAt] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const hiding = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef(false)
  const jumpedAt = useRef(0)

  const hideLater = () => {
    clearTimeout(hiding.current)
    hiding.current = setTimeout(() => { if (!held.current && !track.current?.matches(':focus-visible')) setShown(false) }, HIDE_AFTER_MS)
  }
  const show = () => { setShown(true); hideLater() }

  useEffect(() => {
    const scroller = main?.querySelector('[data-page-scroll]')
    if (!scroller) return
    let frame = 0
    const onScroll = () => {
      if (held.current || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const top = scroller.getBoundingClientRect().top
        const topOf = ({ first }: { first: Person }) => (document.getElementById(personRowId(first.id))?.getBoundingClientRect().top ?? Infinity) - top
        if (stops[0] && topOf(stops[0]) <= LIST_LINE) show()
        else setShown(false)
        // The last letters cannot reach the top of the page. The one that was chosen counts, not the one above it.
        if (performance.now() - jumpedAt.current > JUMP_MS) setAt(Math.max(stops.findLastIndex(stop => topOf(stop) <= READING_LINE), 0))
      })
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => { scroller.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); clearTimeout(hiding.current) }
  }, [main, stops])

  const go = (index: number) => {
    const next = Math.min(Math.max(index, 0), stops.length - 1)
    const stop = stops[next]
    if (!stop) return
    setAt(next)
    jumpedAt.current = performance.now()
    onLetter(stop.letter)
    document.getElementById(personRowId(stop.first.id))?.scrollIntoView({ block: 'start' })
  }
  const follow = (event: PointerEvent) => {
    const box = track.current!.getBoundingClientRect()
    const next = Math.min(Math.max(Math.floor((event.clientY - box.top) / box.height * stops.length), 0), stops.length - 1)
    if (next === at && holding) return
    go(next)
    // A tiny tick under the thumb for each letter, on phones that can do that.
    if (event.pointerType === 'touch') navigator.vibrate?.(5)
  }
  const release = () => {
    if (!held.current) return
    held.current = false
    setHolding(false)
    onLetter(undefined)
    show()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const next = { ArrowUp: at - 1, ArrowLeft: at - 1, ArrowDown: at + 1, ArrowRight: at + 1, Home: 0, End: stops.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    go(next)
  }

  const current = stops[at] ?? stops[0]
  if (!main || !current) return null
  return createPortal(
    <div data-letter-slider data-shown={shown || holding} className="pointer-events-none absolute inset-y-4 right-0 z-10 flex items-center max-md:bottom-24">
      <div ref={track} role="slider" tabIndex={0} aria-label="Jump to a letter" aria-orientation="vertical" aria-valuemin={1} aria-valuemax={stops.length} aria-valuenow={at + 1} aria-valuetext={`${current.letter}, ${current.first.name}`}
        onKeyDown={onKeyDown} onFocus={show} onBlur={() => { onLetter(undefined); show() }}
        onPointerDown={event => { event.preventDefault(); held.current = true; setHolding(true); event.currentTarget.setPointerCapture(event.pointerId); follow(event) }}
        onPointerMove={event => { if (held.current) follow(event) }}
        onPointerUp={release} onPointerCancel={release}
        style={{ '--letters': stops.length } as CSSProperties}
        className="letter-track relative flex w-7 touch-none select-none flex-col rounded-l-2xl border border-r-0 border-border bg-popover text-[0.6875rem] font-bold leading-none text-muted-foreground shadow-lg shadow-black/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {stops.map(({ letter }, index) => {
          const away = holding ? Math.abs(index - at) : 9
          return (
            <span key={letter} aria-hidden="true" style={{ '--near': Math.max(3 - away, 0) } as CSSProperties} className="letter grid min-h-0 flex-1 place-items-center">
              <span className={cn('grid h-[1.15rem] min-w-[1.15rem] place-items-center rounded-full px-0.5', index === at && 'bg-primary text-primary-foreground')}>{letter}</span>
            </span>
          )
        })}
        {holding && <span aria-hidden="true" style={{ top: `${(at + 0.5) / stops.length * 100}%` }} className="letter-bubble absolute right-16 flex h-16 -translate-y-1/2 items-center gap-3 rounded-full bg-primary pl-2 pr-5 text-primary-foreground shadow-xl shadow-black/30">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-primary-foreground text-2xl font-black text-primary">{current.letter}</span>
          <span className="whitespace-nowrap"><span className="block max-w-[9rem] truncate text-base font-bold leading-tight">{current.first.name}</span>{current.count > 1 && <span className="block text-xs font-medium leading-tight">and {current.count - 1} more</span>}</span>
        </span>}
      </div>
    </div>, main)
}
