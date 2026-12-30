import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** For browsers that do not say when a swipe has ended. */
const REST_MS = 100

interface SlidesProps {
  /** Read out by screen readers. */
  label: string
  /** What can be focused in one that is not in view needs `tabIndex={-1}`. */
  slides: { id: string; name: string; content: ReactNode }[]
  current: string
  onChange: (id: string) => void
}

/** A few things side by side, one at a time: swipe, or tap a name. The edge of the next one shows that there is more. */
export function Slides({ label, slides, current, onChange }: SlidesProps) {
  const names = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined)
  const index = Math.max(slides.findIndex(({ id }) => id === current), 0)
  const order = slides.map(({ id }) => id).join()

  const centre = (row: HTMLElement | null, at: number) => {
    const item = row?.children[at] as HTMLElement | undefined
    if (row && item) row.scrollTo({ left: item.offsetLeft - (row.clientWidth - item.offsetWidth) / 2 })
  }
  useEffect(() => centre(names.current, index), [index])
  // Someone else can add or remove one while this is open. The same one stays in view.
  const shown = useRef(index)
  useEffect(() => { shown.current = index })
  useEffect(() => centre(track.current, shown.current), [order])

  useEffect(() => () => clearTimeout(rest.current), [])

  // Waits until it stands still, so the page does nothing during a swipe, and what is only passed on the way does not count.
  const onScroll = () => {
    clearTimeout(rest.current)
    rest.current = setTimeout(arrive, REST_MS)
  }
  const arrive = () => {
    clearTimeout(rest.current)
    const row = track.current
    if (!row) return
    const middle = row.scrollLeft + row.clientWidth / 2
    const away = ([...row.children] as HTMLElement[]).map(item => Math.abs(item.offsetLeft + item.offsetWidth / 2 - middle))
    const nearest = away.indexOf(Math.min(...away))
    if (nearest !== index) onChange(slides[nearest]!.id)
  }

  return (
    <div className="space-y-3">
      <div ref={names} role="group" aria-label={label} className="no-scrollbar relative -mx-5 flex gap-2 overflow-x-auto scroll-smooth px-5 py-1 motion-reduce:scroll-auto sm:-mx-6 sm:px-6">
        {slides.map(({ id, name }, at) => (
          <button key={id} type="button" aria-pressed={at === index} className="chip" onClick={() => {
            onChange(id)
            centre(track.current, at)
          }}><span className="max-w-[11rem] truncate">{name}</span></button>
        ))}
      </div>
      <div ref={track} tabIndex={0} role="group" aria-label={slides[index]?.name} onScroll={onScroll} onScrollEnd={arrive}
        className="no-scrollbar relative -mx-5 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto overscroll-x-contain scroll-smooth px-[14%] motion-reduce:scroll-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:-mx-6">
        {slides.map(({ id, content }, at) => (
          <div key={id} aria-hidden={at !== index} className="w-full shrink-0 snap-center">{content}</div>
        ))}
      </div>
      <div aria-hidden="true" className="flex h-1.5 justify-center gap-1.5">
        {slides.map(({ id }, at) => <span key={id} className={cn('h-1.5 rounded-full transition-all duration-200', at === index ? 'w-5 bg-primary' : 'w-1.5 bg-muted-foreground/40')} />)}
      </div>
    </div>
  )
}
