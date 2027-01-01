/** The pages of an event. Each is a file of its own, loaded when it is first needed or in a quiet moment before that. */
export const EVENT_PAGE_FILES = {
  home: () => import('../pages/TripDashboardPage'),
  expenses: () => import('../pages/ExpensesPage'),
  addExpense: () => import('../pages/AddExpensePage'),
  editExpense: () => import('../pages/EditExpensePage'),
  members: () => import('../pages/MembersPage'),
  member: () => import('../pages/MemberDetailPage'),
  funds: () => import('../pages/FundsPage'),
  closing: () => import('../pages/ClosingPage'),
  activity: () => import('../pages/ActivityPage'),
  settings: () => import('../pages/TripSettingsPage'),
}
