import { useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useToast } from '@/hooks/use-toast'
import type { Balance } from '@/lib/balances'
import { COPY_CHOICES, copySummary, groupByPaid, lastCopyChoice, saveCopyChoice, type CopyWho } from '@/lib/copy-summary'
import { expectedByMember } from '@/lib/expected'
import { copyText } from '@/lib/share'
import type { TripDetails, TripMember } from '@/types/trip'

const NOBODY: Record<CopyWho, string> = { EVERYONE: 'No members yet', PAID: 'Nobody has paid yet', NOT_PAID: 'Everyone has paid' }

/** Copies a message about who has paid, ready for a group chat. The last choice of who to include is remembered on this device. */
export function CopyMenu({ trip, members, balances }: { trip: TripDetails; members: TripMember[]; balances: Record<string, Balance> }) {
  const { toast } = useToast()
  const [who, setWho] = useState(lastCopyChoice)
  const groups = groupByPaid(members, balances, expectedByMember(trip, balances))

  const choose = (value: string) => {
    setWho(value as CopyWho)
    saveCopyChoice(value as CopyWho)
  }
  const copy = async (detailed: boolean) => {
    const text = copySummary({ event: trip, people: members, balances, who, detailed })
    if (!await copyText(text, 'Copy this message:')) return
    toast({ title: 'Message copied', description: `${COPY_CHOICES.find(choice => choice.id === who)!.label}: ${groups[who].length} ${groups[who].length === 1 ? 'person' : 'people'}` })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" aria-label="Copy message" className="rounded-full shadow-sm"><Copy className="w-4 h-4 sm:mr-2" /> <span className="hidden sm:inline">Copy</span></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={8} className="w-56">
        <DropdownMenuLabel id="copy-who">Who to include</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={who} onValueChange={choose} aria-labelledby="copy-who">
          {COPY_CHOICES.map(({ id, label }) => (
            // Choosing keeps the menu open, because copying is the next tap.
            <DropdownMenuRadioItem key={id} value={id} onSelect={event => event.preventDefault()} className="min-h-9 cursor-pointer">
              {label}<span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">{groups[id].length}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {groups[who].length === 0
          ? <p className="px-2 py-2 text-sm text-muted-foreground">{NOBODY[who]}. Nothing to copy.</p>
          : <>
              <DropdownMenuItem className="min-h-9 cursor-pointer font-medium" onSelect={() => { void copy(false) }}>Copy summary</DropdownMenuItem>
              {who !== 'NOT_PAID' && <DropdownMenuItem className="min-h-9 cursor-pointer font-medium" onSelect={() => { void copy(true) }}>Copy detailed</DropdownMenuItem>}
            </>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
