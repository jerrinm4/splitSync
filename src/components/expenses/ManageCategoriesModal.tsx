import { useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useCategories, useAddCategory, useUpdateCategory, useDeleteCategory } from '@/features/expenses/hooks/useCategories'
import { useTrip } from '@/features/trips/hooks/useTrip'
import { useTripAccess } from '@/features/trips/hooks/useTripAccess'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useToast } from '@/hooks/use-toast'
import { Pencil, Plus, Tag, Trash2 } from 'lucide-react'
import { formatMoney } from '@/lib/money'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import type { Category } from '@/types/trip'

const CATEGORY_COLORS = [
  '#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316',
  '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6'
] as const

function Colors({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div role="group" aria-label="Color" className="flex flex-wrap">
      {CATEGORY_COLORS.map(color => (
        <button key={color} type="button" aria-label={`Choose color ${color}`} aria-pressed={value === color} onClick={() => onChange(color)} className="grid h-11 w-11 place-items-center rounded-full md:h-9 md:w-9">
          <span className={cn('h-7 w-7 rounded-full md:h-6 md:w-6', value === color && 'ring-2 ring-foreground ring-offset-2 ring-offset-popover')} style={{ backgroundColor: color }} />
        </button>
      ))}
    </div>
  )
}

interface ManageCategoriesModalProps {
  tripId: string;
  trigger?: React.ReactNode;
}

export function ManageCategoriesModal({ tripId, trigger }: ManageCategoriesModalProps) {
  const { data: categories = [], isLoading } = useCategories(tripId)
  const { can } = useTripAccess(useTrip(tripId).data)
  const addCategory = useAddCategory()
  const updateCategory = useUpdateCategory()
  const deleteCategory = useDeleteCategory()
  const { toast } = useToast()

  const [isOpen, setIsOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryColor, setNewCategoryColor] = useState<string>(CATEGORY_COLORS[0])
  const [newEstimatedBudget, setNewEstimatedBudget] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editColor, setEditColor] = useState<string>(CATEGORY_COLORS[0])
  const [editEstimatedBudget, setEditEstimatedBudget] = useState('')

  const [deletingId, setDeletingId] = useState<string | null>(null)

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newCategoryName.trim()) return
    const estimatedAmountPaise = newEstimatedBudget ? Math.round(parseFloat(newEstimatedBudget) * 100) : 0
    try {
      await addCategory.mutateAsync({
        tripId,
        name: newCategoryName.trim(),
        color: newCategoryColor,
        estimatedAmountPaise
      })
      setNewCategoryName('')
      setNewEstimatedBudget('')
      setNewCategoryColor(CATEGORY_COLORS[Math.floor(Math.random() * CATEGORY_COLORS.length)] || CATEGORY_COLORS[0])
      toast({ title: 'Category added' })
    } catch (error) {
      toast({ title: 'Error adding category', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  const handleSaveEdit = async () => {
    if (!editingId || !editName.trim()) return
    const estimatedAmountPaise = editEstimatedBudget ? Math.round(parseFloat(editEstimatedBudget) * 100) : 0
    try {
      await updateCategory.mutateAsync({
        categoryId: editingId,
        tripId,
        name: editName.trim(),
        color: editColor,
        estimatedAmountPaise
      })
      setEditingId(null)
      toast({ title: 'Category updated' })
    } catch (error) {
      toast({ title: 'Error updating category', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  const handleDelete = async () => {
    if (!deletingId) return
    try {
      await deleteCategory.mutateAsync({ categoryId: deletingId, tripId })
      toast({ title: 'Category deleted' })
    } catch (error) {
      toast({ title: 'Error deleting category', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
    setDeletingId(null)
  }

  if (!can('categories.add') && !can('categories.edit') && !can('categories.delete')) return null

  const startEdit = (category: Category) => {
    setEditingId(category.id)
    setEditName(category.name)
    setEditColor(category.color)
    setEditEstimatedBudget(category.estimated_amount_paise ? (category.estimated_amount_paise / 100).toString() : '')
  }

  return (
    <>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogTrigger asChild>{trigger || <Button variant="outline" size="sm"><Tag /> Manage Categories</Button>}</DialogTrigger>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Manage Categories</DialogTitle>
            <DialogDescription>Add, rename or remove categories and set their estimated budgets.</DialogDescription>
          </DialogHeader>

          {can('categories.add') && <form onSubmit={handleAdd} className="space-y-3">
            <div className="grid gap-3 min-[400px]:grid-cols-[1fr_9rem]">
              <div className="space-y-2"><Label htmlFor="category-name">Category Name</Label><Input id="category-name" value={newCategoryName} onChange={event => setNewCategoryName(event.target.value)} placeholder="For example, Food" autoComplete="off" /></div>
              <div className="space-y-2"><Label htmlFor="category-budget">Estimated Budget</Label><Input id="category-budget" type="number" inputMode="decimal" step="0.01" min="0" placeholder="0" value={newEstimatedBudget} onChange={event => setNewEstimatedBudget(event.target.value)} /></div>
            </div>
            <Colors value={newCategoryColor} onChange={setNewCategoryColor} />
            <Button type="submit" className="w-full" disabled={!newCategoryName.trim() || addCategory.isPending}><Plus /> Add Category</Button>
          </form>}

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Existing Categories</h3>
            {isLoading ? <p className="py-4 text-center text-sm text-muted-foreground">Loading...</p>
              : categories.length === 0 ? <p className="rounded-xl border border-dashed border-border py-4 text-center text-sm text-muted-foreground">No categories added yet.</p>
                : <ul className="divide-y divide-border rounded-xl border border-border">
                    {categories.map(category => (
                      <li key={category.id}>
                        {editingId === category.id ? (
                          <form onSubmit={event => { event.preventDefault(); void handleSaveEdit() }} className="space-y-3 p-3">
                            <div className="grid gap-3 min-[400px]:grid-cols-[1fr_9rem]">
                              <Input aria-label="Edit category name" value={editName} onChange={event => setEditName(event.target.value)} autoComplete="off" autoFocus />
                              <Input aria-label="Edit category budget" type="number" inputMode="decimal" step="0.01" min="0" placeholder="Estimated Budget" value={editEstimatedBudget} onChange={event => setEditEstimatedBudget(event.target.value)} />
                            </div>
                            <Colors value={editColor} onChange={setEditColor} />
                            <div className="grid grid-cols-2 gap-2">
                              <Button type="button" variant="outline" onClick={() => setEditingId(null)}>Cancel</Button>
                              <Button type="submit" disabled={!editName.trim() || updateCategory.isPending}>Save</Button>
                            </div>
                          </form>
                        ) : (
                          <div className="flex min-h-14 items-center gap-3 py-1 pl-3 pr-1">
                            <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
                            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{category.name}</span>
                              <span className="block text-xs text-muted-foreground">Budget: {category.estimated_amount_paise ? formatMoney(category.estimated_amount_paise) : 'Not set'}</span></span>
                            {can('categories.edit') && <Button size="icon" variant="ghost" aria-label={`Edit category ${category.name}`} onClick={() => startEdit(category)}><Pencil /></Button>}
                            {can('categories.delete') && <Button size="icon" variant="ghost" className="text-negative hover:text-negative" aria-label={`Delete category ${category.name}`} onClick={() => setDeletingId(category.id)}><Trash2 /></Button>}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        isOpen={!!deletingId}
        onClose={() => setDeletingId(null)}
        onConfirm={handleDelete}
        title="Delete Category"
        description="This will remove the category from all associated expenses. The expenses themselves will not be deleted."
      />
    </>
  )
}
