import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { MoreVertical, UserCheck, UserMinus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { takingPartLabel } from '@/features/members/taking-part'
import type { TripMember } from '@/types/trip'

/** One person on the sheet. The name opens their page with every payment. */
export function PersonRow({ tripId, member, detail, value, action, onPart }: { tripId: string; member: TripMember; detail?: ReactNode; value?: ReactNode; action?: ReactNode; /** Left out for people who may not change it. */ onPart?: (member: TripMember) => void }) {
  return (
    <li className="flex items-center gap-x-2 py-2 text-sm">
      <span className="min-w-0 flex-1">
        <Link to="/trips/$tripId/members/$memberId" params={{ tripId, memberId: member.id }} className="relative rounded font-medium [overflow-wrap:anywhere] after:absolute after:-inset-x-1 after:-inset-y-2.5 after:content-[''] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{member.name}</Link>
        {/* The amount stands above the button, so the reason beside it has room on a phone. */}
        {detail && <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {(value || action) && <span className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">{value && <span className="font-semibold">{value}</span>}{action}</span>}
        {onPart && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="-mr-2" aria-label={`More for ${member.name}`}><MoreVertical /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52"><DropdownMenuItem onSelect={() => onPart(member)}>{member.status === 'INACTIVE' ? <UserCheck /> : <UserMinus />} {takingPartLabel(member)}</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>}
      </span>
    </li>
  )
}
