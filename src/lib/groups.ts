export const ALL_GROUP_ID = 'all-members'

interface Member { id: string; status?: string }
interface Group { id: string; name: string; member_ids: string[]; amount_paise?: number | null }

/** Puts a built-in "All" group first. It is worked out from the member list, so new members join it automatically. */
export function withAllGroup(groups: Group[], members: Member[]): Group[] {
  const active = members.filter(member => member.status !== 'INACTIVE').map(member => member.id)
  if (!active.length) return groups
  return [{ id: ALL_GROUP_ID, name: 'All', member_ids: active }, ...groups]
}
