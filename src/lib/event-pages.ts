import { ClipboardCheck, CreditCard, History, Home, Receipt, Settings, Users } from 'lucide-react'

/** The pages of an event, in the order of the menu. The first four are also the tabs on phones. */
export const EVENT_PAGES = [
  { to: '/trips/$tripId', page: '', label: 'Home', icon: Home },
  { to: '/trips/$tripId/expenses', page: 'expenses', label: 'Expenses', icon: Receipt },
  { to: '/trips/$tripId/members', page: 'members', label: 'Members', icon: Users },
  { to: '/trips/$tripId/funds', page: 'funds', label: 'Funds', icon: CreditCard },
  { to: '/trips/$tripId/closing', page: 'closing', label: 'Closing', icon: ClipboardCheck },
  { to: '/trips/$tripId/activity', page: 'activity', label: 'Activity', icon: History },
  { to: '/trips/$tripId/settings', page: 'settings', label: 'Settings', icon: Settings },
] as const
export const EVENT_TABS = EVENT_PAGES.slice(0, 4)

/** Which of these pages an address belongs to, such as "expenses" for the form that edits one. */
export const eventPageOf = (pathname: string) => pathname.split('/')[3] ?? ''
