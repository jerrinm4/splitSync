import { useNavigate } from '@tanstack/react-router'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import type { z } from 'zod'
import { AmountFields } from '@/components/events/AmountFields'
import { EventKindPicker } from '@/components/events/EventKindPicker'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/ui/page-header'
import { useCreateTrip } from '@/features/trips/hooks/useTrips'
import { useGoBack } from '@/hooks/use-go-back'
import { useOnline } from '@/hooks/use-online'
import { useToast } from '@/hooks/use-toast'
import { eventKind } from '@/lib/event-kinds'
import { parseOptionalAmount } from '@/lib/money'
import { createTripSchema } from '@/lib/validation'

type CreateTripValues = z.infer<typeof createTripSchema>

export default function CreateTripPage() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const online = useOnline()
  const createTrip = useCreateTrip()
  const goBack = useGoBack(() => { void navigate({ to: '/trips', search: { all: true } }) })
  const form = useForm<CreateTripValues>({
    resolver: zodResolver(createTripSchema),
    defaultValues: { name: '', kind: 'TRIP', note: '', currency: 'INR', perHead: '', groups: [] },
  })
  const kind = useWatch({ control: form.control, name: 'kind' })

  const save = async ({ perHead, groups, ...details }: CreateTripValues) => {
    try {
      const { id } = await createTrip.mutateAsync({
        ...details, perHeadPaise: parseOptionalAmount(perHead) ?? null,
        groups: groups.filter(group => group.name).map(group => ({ name: group.name, amountPaise: parseOptionalAmount(group.amount) ?? null })),
      })
      toast({ title: 'Event created', description: online ? undefined : 'It is on this device now, and is sent when you are back online.' })
      void navigate({ to: '/trips/$tripId', params: { tripId: id }, replace: true })
    } catch (error) {
      toast({ title: 'The event was not created', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="New event" onBack={{ label: 'Back', go: goBack }} />
      <Card className="p-4 md:p-5">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(save)} className="space-y-5">
            <EventKindPicker value={kind} onChange={value => form.setValue('kind', value)} />
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem><FormLabel>Name</FormLabel><FormControl><Input placeholder={eventKind(kind).example} autoComplete="off" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="note" render={({ field }) => (
              <FormItem><FormLabel>Note (Optional)</FormLabel><FormControl><Input placeholder="Any details..." autoComplete="off" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <AmountFields form={form} />
            {!online && <p className="text-sm text-muted-foreground">You’re offline. The event is made on this device, and you can add people and expenses right away.</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" type="button" onClick={goBack}>Cancel</Button>
              <Button type="submit" disabled={createTrip.isPending}>{createTrip.isPending ? 'Creating...' : 'Create event'}</Button>
            </div>
          </form>
        </Form>
      </Card>
    </div>
  )
}
