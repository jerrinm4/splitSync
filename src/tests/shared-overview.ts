import { personWallets } from '../lib/cash'
import { activeExpenses, isEstimated, totalOf } from '../lib/expense-list'
import { amountGroupOf, groupsWithAmount } from '../lib/expected'
import { peopleOf } from '../lib/sponsors'
import type { SharedOverview, TripDetails } from '../types/trip'

/** What shared_overview() in the database has to answer, worked out with the rules of the app. The stand-in server uses it, and `pnpm test:db` compares both. */
export function sharedOverview(event: TripDetails): SharedOverview {
  const wallets = personWallets(event)
  const keptBy = ({ inHand, balance }: { inHand: number; balance: number }) => Math.min(inHand, Math.max(balance, 0))
  const collected = Object.values(wallets).reduce((sum, wallet) => sum + wallet.putIn - keptBy(wallet), 0)
  const spent = totalOf(activeExpenses(event.expenses).filter(expense => !isEstimated(expense)))
  const groups = [...groupsWithAmount(event.trip_member_groups), undefined].flatMap(group => {
    const list = peopleOf(event).filter(({ id }) => amountGroupOf(event.trip_member_groups, id)?.id === group?.id)
    const shares = list.filter(({ id }) => wallets[id]!.costs > 0).map(({ id }) => wallets[id]!.share)
    const people = shares.length || list.filter(({ status }) => status === 'ACTIVE').length
    const asked = event.closed_at ? null : group?.amount_paise || event.per_head_paise || null
    if (!people || (!shares.length && !asked)) return []
    return [{ name: group?.name ?? null, people, asked, share: shares.length ? Math.round(shares.reduce((sum, share) => sum + share, 0) / shares.length) : null, lowest: shares.length ? Math.min(...shares) : null, highest: shares.length ? Math.max(...shares) : null }]
  })
  return {
    collected, left: collected - spent, groups: event.share_show_per_head === false ? null : groups,
    people: event.share_show_people === false ? null : Object.entries(wallets).map(([member_id, wallet]) => ({ member_id, own_paid_paise: wallet.own, kept_paise: keptBy(wallet), costs_paise: wallet.costs })),
  }
}
