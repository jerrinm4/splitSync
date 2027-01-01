import { Link } from '@tanstack/react-router'
import { Handshake, Plus } from 'lucide-react'
import { PendingBadge } from '@/components/layout/SyncStatus'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Money } from '@/components/ui/money'
import type { PersonWallet } from '@/lib/cash'
import { sponsorGave } from '@/lib/sponsors'
import type { TripDetails, TripMember } from '@/types/trip'

/** One sponsor and what they gave to the event wallet. A tap opens their page with every amount. */
export function SponsorCard({ trip, member, wallet, onAdd }: { trip: TripDetails; member: TripMember; wallet: PersonWallet; /** Left out for people who may not add money. */ onAdd?: () => void }) {
  return (
    <li className="relative flex items-center gap-3 rounded-2xl border border-border bg-card p-3 pr-4 transition-colors hover:bg-accent has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring">
      <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-primary"><Handshake className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold leading-snug">
          {/* The whole card is this link. */}
          <Link to="/trips/$tripId/members/$memberId" params={{ tripId: trip.id, memberId: member.id }} className="min-w-0 [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:outline-none">{member.name}</Link>
          <Badge variant="outline">{member.sponsor_label}</Badge>{member.status === 'INACTIVE' && <Badge variant="secondary">Did not take part</Badge>}<PendingBadge show={member.pending} />
        </p>
        {member.note && <p className="line-clamp-1 text-xs text-muted-foreground">{member.note}</p>}
        <p className="mt-0.5 text-xs text-muted-foreground">Gave <Money paise={sponsorGave(wallet)} currency={trip.currency} className="text-sm font-bold text-foreground" /></p>
        {/* Two people can change the event at the same time, so this can still happen. */}
        {wallet.costs > 0 && <p className="text-xs font-medium text-warning">Has a share of <Money paise={wallet.costs} currency={trip.currency} />. Take them out of those expenses.</p>}
      </div>
      {onAdd && <Button type="button" variant="outline" size="sm" aria-label={`Add money from ${member.name}`} onClick={onAdd} className="relative z-[1] shrink-0 rounded-full"><Plus /> Add</Button>}
    </li>
  )
}
