import { cn } from '@/lib/utils'

/**
 * The two halves of the banknote in the logo, which come together and split again. The movement is in src/index.css:
 * `data-note` is "pull" (follows the finger), "busy" (keeps splitting and joining) or nothing (stands still).
 */
export const SplitNote = ({ className, state }: { className?: string; state?: 'pull' | 'busy' }) => (
  <svg aria-hidden="true" viewBox="86 136 340 240" data-note={state} className={cn('split-note', className)}>
    <g fillRule="evenodd" transform="rotate(-10 256 256)">
      <path className="note-left" d="M134 164H274L257 216A40 40 0 0 0 233 289L214 348H134A28 28 0 0 1 106 320V192A28 28 0 0 1 134 164ZM140 256a13 13 0 1 0 26 0a13 13 0 1 0-26 0Z" />
      <path className="note-right" d="M378 348H238L255 296A40 40 0 0 0 279 223L298 164H378A28 28 0 0 1 406 192V320A28 28 0 0 1 378 348ZM346 256a13 13 0 1 0 26 0a13 13 0 1 0-26 0Z" />
    </g>
  </svg>
)

/** Shown for the moment the app needs to start. */
export const Starting = ({ children }: { children?: React.ReactNode }) => (
  <div role="status" className="flex flex-col items-center gap-4 text-center">
    <span className="grid h-20 w-20 place-items-center rounded-[1.4rem] bg-gradient-to-br from-[#7f5cf5] to-[#4a1fb0] shadow-xl shadow-black/20"><SplitNote state="busy" className="w-14 text-white" /></span>
    {children ?? <span className="sr-only">Loading...</span>}
  </div>
)
