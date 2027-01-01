import { useState } from 'react'
import { FileSpreadsheet, FileText } from 'lucide-react'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { downloadFile, expensesToCsv, exportFilename } from '@/lib/export'
import type { Expense, TripDetails } from '@/types/trip'

interface ExportMenuProps {
  trip: TripDetails
  expenses: Expense[]
  /** Whether the page knows how the expenses are split. The shared page often does not. */
  hasShares?: boolean
  /** The button that opens the menu. */
  children: React.ReactNode
}

/** Saves the given expenses as a CSV or PDF file. Each person's share is only in it when asked for. */
export function ExportMenu({ trip, expenses, hasShares = true, children }: ExportMenuProps) {
  const [ticked, setTicked] = useState(false)
  const withShares = hasShares && ticked
  const [confirmPdf, setConfirmPdf] = useState(false)
  const amount = `${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}`
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={8} className="w-60">
          <DropdownMenuLabel>Export {amount}</DropdownMenuLabel>
          {hasShares && <>
            <DropdownMenuCheckboxItem checked={ticked} onCheckedChange={setTicked} onSelect={event => event.preventDefault()}>With each person's share</DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
          </>}
          <DropdownMenuItem onSelect={() => downloadFile(expensesToCsv(trip, expenses, withShares), exportFilename(trip.name, 'csv'), 'text/csv;charset=utf-8')}>
            <FileSpreadsheet /> CSV for Excel
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setConfirmPdf(true)}>
            <FileText /> PDF report
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmModal
        isOpen={confirmPdf}
        onClose={() => setConfirmPdf(false)}
        onConfirm={async () => { const { exportExpensesPDF } = await import('@/lib/pdf'); await exportExpensesPDF(trip, expenses, withShares) }}
        title="Export as PDF"
        confirmLabel="Download PDF"
        description={`Download ${amount}, with paid and estimated totals${withShares ? ", who paid and each person's share" : ' and who paid'}.`}
        isDestructive={false}
      />
    </>
  )
}
