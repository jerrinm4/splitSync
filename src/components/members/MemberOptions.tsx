import { isSponsor } from '@/lib/sponsors'
import type { TripMember } from '@/types/trip'

/** The names in a list to choose from, sponsors under a heading of their own. */
export function MemberOptions({ members }: { members: TripMember[] }) {
  const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name))
  const sponsors = sorted.filter(isSponsor)
  return <>
    {sorted.filter(member => !isSponsor(member)).map(({ id, name, status }) => <option key={id} value={id}>{name}{status === 'INACTIVE' ? ' (Inactive)' : ''}</option>)}
    {sponsors.length > 0 && <optgroup label="Sponsors">{sponsors.map(({ id, name, sponsor_label }) => <option key={id} value={id}>{name} ({sponsor_label})</option>)}</optgroup>}
  </>
}
