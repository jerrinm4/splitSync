import { LoadError } from '@/components/layout/LoadError'
import { NoAccess } from '@/components/layout/NoAccess'
import { useParams, useNavigate, useSearch, useRouter } from '@tanstack/react-router'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { useAddExpense } from '@/features/expenses/hooks/useExpenses'
import { useToast } from '@/hooks/use-toast'
import { ExpenseForm } from '@/components/expenses/ExpenseForm'

export default function AddExpensePage() {
  const { tripId } = useParams({ strict: false }) as { tripId: string }
  const search = useSearch({ strict: false }) as { prefillMemberId?: string; cashMemberId?: string }
  const { data: trip, isLoading, refetch } = useTrip(tripId)
  const access = useTripAccess(trip)
  const addExpense = useAddExpense()
  const { toast } = useToast()
  const navigate = useNavigate()
  const router = useRouter()

  const goBack = () => {
    if (router.history.canGoBack()) {
      router.history.go(-1)
    } else {
      navigate({ to: "/trips/$tripId", params: { tripId: tripId } })
    }
  }

  const handleCancel = () => {
    goBack()
  }

  const handleSubmit = async (data: any) => {
    try {
      await addExpense.mutateAsync({
        tripId,
        title: data.title,
        amountPaise: data.amountPaise,
        expenseDate: data.expenseDate,
        paymentSource: data.paymentSource,
        paidByMemberId: data.paidByMemberId,
        splitMethod: data.splitMethod,
        note: data.note,
        splits: data.splits,
        payers: data.payers,
        receiptUrl: data.receiptUrl,
        receiptFile: data.receiptFile,
        isPaid: data.isPaid,
        categoryId: data.categoryId,
        cashMemberId: data.cashMemberId
      })

      toast({ title: 'Expense added successfully' })
      goBack()
    } catch (err: any) {
      toast({ title: 'Error adding expense', description: err.message, variant: 'destructive' })
      throw err // Rethrow to let form handle it if needed
    }
  }

  if (isLoading) return <div className="flex justify-center items-center h-screen"><div className="animate-pulse text-primary">Loading...</div></div>
  if (!trip) return <LoadError retry={refetch} />
  if (!access.can('expenses.add')) return <NoAccess tripId={tripId} action="add expenses" />

  return (
    <ExpenseForm
      trip={trip}
      prefillMemberId={search.prefillMemberId}
      cashMemberId={search.cashMemberId}
      onSubmit={handleSubmit}
      onCancel={handleCancel}
      isSubmitting={addExpense.isPending}
      submitLabel="Save Expense"
      pageTitle="Add Expense"
    />
  )
}
