import { Check, Moon, Palette, Sun, SunMoon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useTheme, type ThemeColor, type ThemeMode } from '@/lib/theme'

const MODES: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'dark', label: 'Dark', icon: Moon }, { value: 'light', label: 'Light', icon: Sun }, { value: 'system', label: 'Same as device', icon: SunMoon },
]
const COLORS: { value: ThemeColor; label: string; dot: string }[] = [{ value: 'default', label: 'Purple', dot: '#7c5cf0' }, { value: 'yellow', label: 'Yellow', dot: '#f0b90b' }]

export function ThemeMenu({ fallback }: { fallback?: ThemeMode }) {
  const { mode, color, setMode, setColor } = useTheme(fallback)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Theme and colour"><Palette /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={8} className="w-52">
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        {MODES.map(({ value, label, icon: Icon }) => (
          <DropdownMenuItem key={value} role="menuitemradio" aria-checked={mode === value} onSelect={event => { event.preventDefault(); setMode(value) }}>
            <Icon aria-hidden="true" /> <span className="flex-1">{label}</span> {mode === value && <Check aria-hidden="true" className="text-primary" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Colour</DropdownMenuLabel>
        {COLORS.map(({ value, label, dot }) => (
          <DropdownMenuItem key={value} role="menuitemradio" aria-checked={color === value} onSelect={event => { event.preventDefault(); setColor(value) }}>
            <span aria-hidden="true" className="h-4 w-4 rounded-full" style={{ backgroundColor: dot }} /> <span className="flex-1">{label}</span> {color === value && <Check aria-hidden="true" className="text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
