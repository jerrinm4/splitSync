import { useState } from 'react'
import { FileSpreadsheet, FileText } from 'lucide-react'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { downloadFile, expensesToCsv, exportFilename } from '@/lib/export'
import type { Expense, TripDetails } from '@/types/trip'

/** Saves the given expenses as a CSV or PDF file. `children` is the button that opens the menu. */
export function ExportMenu({ trip, expenses, children }: { trip: TripDetails; expenses: Expense[]; children: React.ReactNode }) {
  const [confirmPdf, setConfirmPdf] = useState(false)
  const amount = `${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}`
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={8} className="w-52">
          <DropdownMenuLabel>Export {amount}</DropdownMenuLabel>
          <DropdownMenuItem className="min-h-10 cursor-pointer" onSelect={() => downloadFile(expensesToCsv(trip, expenses), exportFilename(trip.name, 'csv'), 'text/csv;charset=utf-8')}>
            <FileSpreadsheet /> CSV for Excel
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-10 cursor-pointer" onSelect={() => setConfirmPdf(true)}>
            <FileText /> PDF report
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmModal
        isOpen={confirmPdf}
        onClose={() => setConfirmPdf(false)}
        onConfirm={async () => { const { exportExpensesPDF } = await import('@/lib/pdf'); await exportExpensesPDF(trip, expenses) }}
        title="Export as PDF"
        confirmLabel="Download PDF"
        description={`Download ${amount}, with paid and estimated totals, who paid and each person's share.`}
        isDestructive={false}
      />
    </>
  )
}
