import type { EventKind } from '@/lib/event-kinds'
import type { Database } from './database'

/** Set on items whose latest change is still waiting to sync. */
type Pending = { pending?: boolean }
type Row<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row']

export type TripMember = Row<'trip_members'> & { /** What a sponsor is called. Empty for everyone who shares the costs, and missing on copies saved before there were sponsors. */ sponsor_label?: string | null } & Pending
export type Category = Row<'expense_categories'>
export type FundTransaction = Row<'fund_transactions'> & Pending
export type ExpenseShare = { member_id: string; amount_paise: number }
/** What one person paid, and how much of it was wallet money they were given. The rest was their own. Missing where it is not known, as on the shared page. */
export type PayerShare = ExpenseShare & { given_paise?: number }
export type Expense = Row<'expenses'> & {
  expense_splits: ExpenseShare[]
  expense_payers: PayerShare[]
  /** The member whose given money paid for all of this wallet expense. */
  cash_member_id?: string | null
} & Pending
/** Shared wallet money given to a member to buy things, or taken back. */
export type CashHandover = {
  id: string; trip_id: string; member_id: string; type: 'GIVE' | 'RETURN'; amount_paise: number; note: string | null
  occurred_at: string; created_at: string; created_by: string; idempotency_key: string
} & Pending
export type MemberGroup = Row<'trip_member_groups'> & { /** What each person in it should pay. Empty when it is only used to pick people. */ amount_paise?: number | null }
export type Trip = Row<'trips'> & { kind?: EventKind; /** What everyone outside a group with an amount should pay. */ per_head_paise?: number | null; show_estimated_per_head?: boolean; rounding_mode?: 'PAISE' | 'FLOOR' | 'CEIL'; /** When an admin closed the event. Nothing that changes a share can be saved after that, until it is opened again. */ closed_at?: string | null; /** The shared link also shows who shares each expense, and how much. */ share_show_split?: boolean; /** What each person paid, and what they owe or get back. Missing when the database does not know it yet. */ share_show_people?: boolean; share_show_per_head?: boolean } & /** The event itself is not on the server yet. */ Pending
export type TripDetails = Trip & {
  /** Missing on copies saved before co-admin permissions existed. */
  trip_admins?: { user_id: string; permissions?: string[] }[]
  trip_members: TripMember[]
  trip_member_groups: MemberGroup[]
  expense_categories: Category[]
  expenses: Expense[]
  fund_transactions: FundTransaction[]
  /** Missing on the shared page, and on copies saved before money could be given to people. */
  cash_handovers?: CashHandover[]
  /** Only on the shared page: results it cannot work out, because it is not told who was given money and how expenses are split. */
  person_money?: PersonMoney[]
  /** Only on the shared page. Missing while the database does not have shared_overview() yet. */
  overview?: SharedOverview
}
export interface PersonMoney { member_id: string; own_paid_paise: number; kept_paise: number; /** Their part of every expense they are in. */ costs_paise?: number }
/** What shared_overview() in the database answers. Groups and people are null when an admin hides them. */
export interface SharedOverview {
  collected: number
  left: number
  /** People with the same amount per head. No name means everyone outside the groups, and no share that there are no costs yet. */
  groups: { name: string | null; people: number; asked: number | null; share: number | null; lowest: number | null; highest: number | null }[] | null
  people: PersonMoney[] | null
}
export interface UpiSettings {
  trip_id: string
  pay_token?: string
  enabled: boolean
  upi_id: string
  payee_name: string
  amount_paise: number
  note: string
  allow_amount_edit: boolean
  show_qr: boolean
  show_link: boolean
}
