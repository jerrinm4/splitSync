import { useOnline } from '@/hooks/use-online'
import { useNavigate } from '@tanstack/react-router'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { createTripSchema } from '@/lib/validation'
import { useCreateTrip } from '@/features/trips/hooks/useTrips'
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { EventKindPicker } from '@/components/events/EventKindPicker'
import { AmountFields } from '@/components/events/AmountFields'
import { eventKind } from '@/lib/event-kinds'
import { parseOptionalAmount } from '@/lib/money'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { z } from 'zod'

type CreateTripValues = z.infer<typeof createTripSchema>

export default function CreateTripPage() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const createTrip = useCreateTrip()

  const form = useForm<CreateTripValues>({
    resolver: zodResolver(createTripSchema),
    defaultValues: {
      name: '',
      kind: 'TRIP',
      note: '',
      currency: 'INR',
      perHead: '',
      groups: [],
    }
  })

  const online = useOnline()
  const kind = useWatch({ control: form.control, name: 'kind' })

  const onSubmit = async (data: CreateTripValues) => {
    try {
      const { perHead, groups, ...details } = data
      const trip = await createTrip.mutateAsync({
        ...details, perHeadPaise: parseOptionalAmount(perHead) ?? null,
        groups: groups.filter(group => group.name).map(group => ({ name: group.name, amountPaise: parseOptionalAmount(group.amount) ?? null })),
      })
      toast(trip.groupsSaved ? { title: 'Event created' }
        : { title: 'Event created without all its groups', description: 'Open Members, then Groups, to add them.', variant: 'destructive' })
      navigate({ to: "/trips/$tripId", params: { tripId: trip.id } })
    } catch (error: any) {
      toast({
        title: 'The event was not created',
        description: error.message,
        variant: 'destructive',
      })
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">New event</h1>
      <Card>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <CardHeader>
              <CardTitle>Event details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <EventKindPicker value={kind} onChange={value => form.setValue('kind', value)} />
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Name</FormLabel>
                    <FormControl>
                      <Input placeholder={eventKind(kind).example} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="note"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Note (Optional)</FormLabel>
                    <FormControl>
                      <Input placeholder="Any details..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <AmountFields form={form} />
            </CardContent>
            {!online && <p id="needs-internet" className="px-6 pb-4 text-sm text-foreground"><strong>Needs internet.</strong> You can create an event when you are back online. What you typed stays here.</p>}
            <CardFooter className="justify-end space-x-2">
              <Button variant="outline" type="button" onClick={() => navigate({ to: '/trips' })}>
                Cancel
              </Button>
              <Button type="submit" disabled={createTrip.isPending || !online}>
                {createTrip.isPending ? 'Creating...' : 'Create event'}
              </Button>
            </CardFooter>
          </form>
        </Form>
      </Card>
    </div>
  )
}
