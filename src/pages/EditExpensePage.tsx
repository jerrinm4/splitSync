import { useNavigate, useParams } from '@tanstack/react-router'
import { ExpenseForm, type ExpenseFormData } from '@/components/expenses/ExpenseForm'
import { LoadError } from '@/components/layout/LoadError'
import { NoAccess } from '@/components/layout/NoAccess'
import { PageSkeleton } from '@/components/ui/skeleton'
import { useUpdateExpense } from '@/features/expenses/hooks/useExpenses'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useGoBack } from '@/hooks/use-go-back'
import { useToast } from '@/hooks/use-toast'

export default function EditExpensePage() {
  const { tripId, expenseId } = useParams({ strict: false }) as { tripId: string; expenseId: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const updateExpense = useUpdateExpense()
  const { toast } = useToast()
  const navigate = useNavigate()
  const goBack = useGoBack(() => { void navigate({ to: '/trips/$tripId/expenses', params: { tripId } }) })
  const expense = trip?.expenses.find(item => item.id === expenseId)

  if (isLoading) return <PageSkeleton />
  if (!trip || !expense) return <LoadError retry={refetch} />
  if (!access.canEditExpense(expense)) return <NoAccess tripId={tripId} action="edit this expense" closed={access.closed} />

  const save = async ({ version, ...data }: ExpenseFormData) => {
    await updateExpense.mutateAsync({ tripId, expenseId, expectedVersion: version, ...data })
    toast({ title: 'Expense updated successfully' })
    goBack()
  }
  return <ExpenseForm key={expense.id} trip={trip} initialData={expense} onSubmit={save} onCancel={goBack} submitLabel="Update Expense" pageTitle="Edit Expense" />
}
