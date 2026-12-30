import { useFieldArray, type UseFormReturn } from 'react-hook-form'
import { Plus, Trash2 } from 'lucide-react'
import type { z } from 'zod'
import { Button } from '@/components/ui/button'
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import type { createTripSchema } from '@/lib/validation'

/** What each person should pay, for everyone together or for each group. All of it can stay empty. */
export function AmountFields({ form }: { form: UseFormReturn<z.infer<typeof createTripSchema>> }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'groups' })

  return (
    <fieldset className="space-y-4 border-t border-border pt-4">
      <legend className="float-left mb-1 w-full text-base font-bold tracking-tight">Amount per person (optional)</legend>
      <p className="clear-both text-sm text-muted-foreground">What you expect each person to pay. Add groups when some people pay a different amount. You can change this later.</p>
      {fields.map((group, index) => (
        <div key={group.id} role="group" aria-label={`Group ${index + 1}`} className="flex items-start gap-2">
          <FormField control={form.control} name={`groups.${index}.name`} render={({ field }) => (
            <FormItem className="min-w-0 flex-1">
              <FormLabel>Group name</FormLabel>
              <FormControl><Input placeholder={index % 2 ? 'Without alcohol' : 'With alcohol'} maxLength={60} autoComplete="off" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name={`groups.${index}.amount`} render={({ field }) => (
            <FormItem className="w-28 shrink-0">
              <FormLabel>Amount (₹)</FormLabel>
              <FormControl><Input inputMode="decimal" placeholder="0" autoComplete="off" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove group ${index + 1}`} className="mt-[1.375rem] text-negative hover:text-negative" onClick={() => remove(index)}><Trash2 /></Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => append({ name: '', amount: '' })}><Plus /> Add group</Button>
      <FormField control={form.control} name="perHead" render={({ field }) => (
        <FormItem>
          <FormLabel>{fields.length ? 'Everyone else (₹)' : 'Everyone (₹)'}</FormLabel>
          <FormControl><Input inputMode="decimal" placeholder="0" autoComplete="off" className="sm:max-w-40" {...field} /></FormControl>
          <FormMessage />
        </FormItem>
      )} />
    </fieldset>
  )
}
