import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { ExpenseForm, type ExpenseFormData } from '@/components/expenses/ExpenseForm'
import { LoadError } from '@/components/layout/LoadError'
import { NoAccess } from '@/components/layout/NoAccess'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useAddExpense } from '@/features/expenses/hooks/useExpenses'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useGoBack } from '@/hooks/use-go-back'
import { useToast } from '@/hooks/use-toast'
import { draftKey } from '@/lib/draft-storage'

export default function AddExpensePage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const search = useSearch({ strict: false }) as { prefillMemberId?: string; copy?: string }
  const [round, setRound] = useState(0)
  // An expense for one person, or a copy of another one, does not take the place of the expense someone began by themselves.
  // The empty last part keeps the name drafts had before, so an expense begun before an update is still found.
  const from = [search.copy, search.prefillMemberId, ''].join()
  const key = useMemo(() => draftKey(tripId, from), [tripId, from])
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const addExpense = useAddExpense()
  const { toast } = useToast()
  const navigate = useNavigate()
  const goBack = useGoBack(() => { void navigate({ to: '/trips/$tripId', params: { tripId } }) })

  if (isLoading) return <PageSkeleton />
  if (!trip) return <LoadError retry={refetch} />
  if (!access.can('expenses.add')) return <NoAccess tripId={tripId} action="add expenses" closed={access.closed} />

  const save = async ({ version: _version, ...data }: ExpenseFormData) => {
    await addExpense.mutateAsync({ tripId, ...data })
    toast({ title: 'Expense added successfully' })
    goBack()
  }
  return <ExpenseForm key={`${key}#${round}`} draft={{ key, open: () => setRound(count => count + 1) }} trip={trip} copyFrom={trip.expenses.find(expense => expense.id === search.copy)} prefillMemberId={search.prefillMemberId} onSubmit={save} onCancel={goBack} submitLabel="Save Expense" pageTitle="Add Expense" />
}
