import { createRouter, createRoute, createRootRoute, redirect, lazyRouteComponent } from '@tanstack/react-router'
import AppLayout from '../components/layout/AppLayout'
import PublicLayout from '../components/layout/PublicLayout'
import { Button } from '../components/ui/button'
import { hasPageTransitions, pageTransition } from '../lib/page-moves'
import { EVENT_PAGE_FILES } from './event-page-files'

const LoginPage = lazyRouteComponent(() => import('../pages/LoginPage'))
const TripsPage = lazyRouteComponent(() => import('../pages/TripsPage'))
const CreateTripPage = lazyRouteComponent(() => import('../pages/CreateTripPage'))
const TripDashboardPage = lazyRouteComponent(EVENT_PAGE_FILES.home)
const ExpensesPage = lazyRouteComponent(EVENT_PAGE_FILES.expenses)
const AddExpensePage = lazyRouteComponent(EVENT_PAGE_FILES.addExpense)
const EditExpensePage = lazyRouteComponent(EVENT_PAGE_FILES.editExpense)
const MembersPage = lazyRouteComponent(EVENT_PAGE_FILES.members)
const MemberDetailPage = lazyRouteComponent(EVENT_PAGE_FILES.member)
const FundsPage = lazyRouteComponent(EVENT_PAGE_FILES.funds)
const ClosingPage = lazyRouteComponent(EVENT_PAGE_FILES.closing)
const ActivityPage = lazyRouteComponent(EVENT_PAGE_FILES.activity)
const TripSettingsPage = lazyRouteComponent(EVENT_PAGE_FILES.settings)
const SharedTripPage = lazyRouteComponent(() => import('../pages/SharedTripPage'))
const SharedPayPage = lazyRouteComponent(() => import('../pages/SharedPayPage'))
const NotFoundPage = lazyRouteComponent(() => import('../pages/NotFoundPage'))

const rootRoute = createRootRoute({
  notFoundComponent: NotFoundPage,
  errorComponent: ({ reset }) => (
    <div role="alert" className="grid min-h-dvh place-content-center gap-4 p-6 text-center">
      <h1 className="text-xl font-bold">This page could not be loaded</h1>
      <p>Try again, or reload to get the latest version.</p>
      <Button onClick={reset}>Try again</Button>
      <Button variant="outline" onClick={() => window.location.reload()}>Reload</Button>
    </div>
  ),
})

// Root index — redirect / → /login
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/login' })
  },
})

const publicRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'public',
  component: PublicLayout,
})

const loginRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/login',
  component: LoginPage,
})

const sharedRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/shared/$tripName/$shareToken',
  component: SharedTripPage,
})

// The short address in payment messages. The long one below stays for links that were already sent.
const payRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/p/$payCode',
  component: SharedPayPage,
})

const sharedPayRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/shared/$tripName/$shareToken/pay',
  component: SharedPayPage,
})

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: AppLayout,
})

const tripsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/trips',
  validateSearch: (search: Record<string, unknown>): { all?: boolean; add?: 'expense' } => ({
    all: search.all === true || search.all === 'true' ? true : undefined,
    add: search.add === 'expense' ? 'expense' : undefined,
  }),
  component: TripsPage,
})

const createTripRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/trips/new',
  component: CreateTripPage,
})

const tripDetailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/trips/$tripId',
})

const tripDashboardRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/',
  component: TripDashboardPage,
})

const tripExpensesRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/expenses',
  component: ExpensesPage,
})

const addExpenseRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/expenses/new',
  validateSearch: (search: Record<string, unknown>): { prefillMemberId?: string; copy?: string } => {
    return {
      prefillMemberId: search.prefillMemberId as string | undefined,
      copy: search.copy as string | undefined,
    }
  },
  component: AddExpensePage,
})

const editExpenseRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/expenses/$expenseId/edit',
  component: EditExpensePage,
})

const membersRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/members',
  component: MembersPage,
})

const memberDetailRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/members/$memberId',
  component: MemberDetailPage,
})

const fundsRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/funds',
  component: FundsPage,
})

const closingRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/closing',
  component: ClosingPage,
})

const activityRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/activity',
  validateSearch: (search: Record<string, unknown>): { expense?: string } => ({
    expense: typeof search.expense === 'string' ? search.expense : undefined,
  }),
  component: ActivityPage,
})

const settingsRoute = createRoute({
  getParentRoute: () => tripDetailRoute,
  path: '/settings',
  component: TripSettingsPage,
})

const notFoundRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '*',
  component: NotFoundPage,
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  publicRoute.addChildren([loginRoute, sharedRoute, payRoute, sharedPayRoute]),
  appRoute.addChildren([
    tripsRoute,
    createTripRoute,
    tripDetailRoute.addChildren([
      tripDashboardRoute,
      tripExpensesRoute,
      addExpenseRoute,
      editExpenseRoute,
      membersRoute,
      memberDetailRoute,
      fundsRoute,
      closingRoute,
      activityRoute,
      settingsRoute,
    ]),
  ]),
  notFoundRoute,
])

export const router = createRouter({
  routeTree,
  defaultViewTransition: hasPageTransitions && { types: pageTransition },
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
