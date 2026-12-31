import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'

const HUES = [254, 200, 162, 28, 338, 222, 120, 300, 48, 8]

function hueOf(name: string) {
  let sum = 0
  for (const letter of name) sum = (sum * 31 + letter.codePointAt(0)!) >>> 0
  return HUES[sum % HUES.length]!
}

/** "Asha (work)" is AW: only letters and numbers count, unless a name has none. */
const initials = (name: string) => {
  const letters = name.split(/\s+/).flatMap(word => word.match(/[\p{L}\p{N}]/u) ?? [])
  return (letters.length ? letters[0]! + (letters.length > 1 ? letters.at(-1)! : '') : [...name.trim()][0] ?? '?').toUpperCase()
}

/** A person's initials. The same name always gets the same colour. The name itself is next to it, so this is only decoration. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" style={{ '--hue': hueOf(name) } as CSSProperties} className={cn(
      'flex h-10 w-10 shrink-0 select-none items-center justify-center rounded-full text-sm font-bold',
      'bg-[hsl(var(--hue)_60%_90%)] text-[hsl(var(--hue)_70%_22%)] dark:bg-[hsl(var(--hue)_30%_24%)] dark:text-[hsl(var(--hue)_80%_88%)]',
      className,
    )}>{initials(name)}</span>
  )
}
