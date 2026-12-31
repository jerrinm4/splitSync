import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { zodResolver } from '@hookform/resolvers/zod'
import { CheckCircle2, Clock, Eraser, History, ImagePlus, Trash2, User, Undo2, UserPlus, Wallet } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import type { z } from 'zod'
import { ManageCategoriesModal } from '@/components/expenses/ManageCategoriesModal'
import { PaidWithFields } from '@/components/expenses/PaidWithFields'
import { ReceiptViewer } from '@/components/expenses/ReceiptViewer'
import { SplitSelector, type SplitSelectorRef, type SplitSummary } from '@/components/expenses/SplitSelector'
import { MemberOptions } from '@/components/members/MemberOptions'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageHeader } from '@/components/ui/page-header'
import { Segmented } from '@/components/ui/segmented'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useExpenseDraft, type UntouchedExpense } from '@/features/expenses/hooks/useExpenseDraft'
import type { ExpenseInput } from '@/features/expenses/hooks/useExpenses'
import { useToast } from '@/hooks/use-toast'
import { inWallet as walletAmount, personWallets } from '@/lib/cash'
import { fromDateOnly, toDateOnly } from '@/lib/dates'
import { readDraftPhoto, writeDraftPhoto } from '@/lib/draft-storage'
import { readDraft, splitForNow, startingSplit, type SplitState } from '@/lib/expense-draft'
import { buyersOf, payersOf } from '@/lib/expense-list'
import { formatMoney, isEqualSplit, parseMoneyToPaise } from '@/lib/money'
import { paidParts, paidWithProblem, savedChoice, type PaidWith } from '@/lib/paid-with'
import { shrinkPhoto } from '@/lib/photo'
import { isSponsor } from '@/lib/sponsors'
import { cn } from '@/lib/utils'
import { createExpenseSchema } from '@/lib/validation'
import type { Expense, TripDetails, TripMember } from '@/types/trip'

type ExpenseFormValues = z.infer<typeof createExpenseSchema>
/** `version`: the version of the expense that was opened, to notice when someone else changed it meanwhile. */
export type ExpenseFormData = Omit<ExpenseInput, 'tripId'> & { version?: number }

interface ExpenseFormProps {
  trip: TripDetails
  initialData?: Expense
  /** A new expense that starts with the same details, except for the date and the photo. */
  copyFrom?: Expense
  prefillMemberId?: string
  /** What is filled in stays on this device under this name, until it is saved or cleared. `open` opens the form again. */
  draft?: { key: string; open: () => void }
  onSubmit: (data: ExpenseFormData) => Promise<void>
  onCancel: () => void
  submitLabel: string
  pageTitle: string
}

/** The label and its field beside each other. A message goes below them. */
const ONE_LINE = 'flex flex-wrap items-center gap-x-3 gap-y-1 space-y-0 [&>span]:w-0 [&>span]:flex-1'
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

/** Who a new expense can be for. */
const canJoin = (member: TripMember) => member.status !== 'INACTIVE' && !isSponsor(member)

/** Adds and changes expenses. The bar at the bottom always says what saving will do, so there is no second question afterwards. */
export function ExpenseForm({ trip, initialData, copyFrom, prefillMemberId, draft, onSubmit, onCancel, submitLabel, pageTitle }: ExpenseFormProps) {
  const { toast } = useToast()
  const receiptInputRef = useRef<HTMLInputElement>(null)
  const payersRef = useRef<SplitSelectorRef>(null)
  const splitsRef = useRef<SplitSelectorRef>(null)
  const [editingVersion] = useState(initialData?.version)
  const [receiptFile, setReceiptFile] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const photoTurn = useRef(0)
  const [removeExistingReceipt, setRemoveExistingReceipt] = useState(false)
  const [split, setSplit] = useState<SplitSummary | null>(null)
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const money = (paise: number) => formatMoney(paise, trip.currency)
  const start = initialData ?? copyFrom
  const draftKey = draft?.key
  const [kept] = useState(() => draftKey ? readDraft(draftKey) : undefined)
  const [preparing, setPreparing] = useState(!!kept?.photo)

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  // A disabled person or a sponsor is listed only when this expense already includes them.
  const { payerOptions, splitMembers } = useMemo(() => {
    const members = [...trip.trip_members].sort(byName)
    const listed = (ids: (string | null | undefined)[]) => members.filter(member => canJoin(member) || ids.includes(member.id))
    return {
      payerOptions: listed(initialData ? buyersOf(initialData).map(payer => payer.member_id) : []),
      splitMembers: listed((initialData?.expense_splits || []).map(share => share.member_id)),
    }
  }, [trip.trip_members, initialData])
  // What is in the wallet and with each person without this expense, so editing it does not count it twice.
  const { wallets, inWallet } = useMemo(() => {
    const others = { ...trip, expenses: trip.expenses.filter(expense => expense.id !== initialData?.id) }
    return { wallets: personWallets(others), inWallet: walletAmount(others) }
  }, [trip, initialData])
  const givenLeft = (memberId: string) => wallets[memberId]?.inHand || 0
  // A new expense is for everyone until someone is unticked.
  const [initialSplits] = useState(() => start?.expense_splits?.filter(share => splitMembers.some(member => member.id === share.member_id)) || splitMembers.map(member => ({ member_id: member.id, amount_paise: 0 })))
  const [initialPayers] = useState(() => (start ? buyersOf(start) : []).filter(share => payerOptions.some(member => member.id === share.member_id)))

  const [untouched] = useState((): UntouchedExpense => ({
    values: {
      title: start?.title || '',
      amountString: start ? (start.amount_paise / 100).toFixed(2) : '',
      expenseDate: initialData ? fromDateOnly(initialData.expense_date) : new Date(),
      // What someone bought with given money alone is saved as paid by the wallet, with their name. It is their purchase, so it opens like one.
      paymentSource: start ? (start.payment_source === 'MEMBER' || buyersOf(start).length ? 'MEMBER' : 'TRIP_WALLET') : prefillMemberId ? 'MEMBER' : 'TRIP_WALLET',
      payerMode: (start?.expense_payers?.length || 0) > 1 ? 'MULTIPLE' : 'SINGLE',
      // Someone who is disabled or a sponsor by now cannot pay for a copy.
      paidByMemberId: start ? trip.trip_members.find(member => member.id === buyersOf(start)[0]?.member_id && (initialData || canJoin(member)))?.id : prefillMemberId,
      splitMethod: 'CUSTOM',
      note: start?.note || '',
      isPaid: start?.is_paid !== false,
      categoryId: start?.category_id || null,
    },
    split: startingSplit(initialSplits, start?.split_method === 'CUSTOM' ? 'CUSTOM' : 'EQUAL'),
    payers: startingSplit(initialPayers, isEqualSplit(initialPayers) ? 'EQUAL' : 'CUSTOM'),
    // A copy is a new purchase, so it starts with given money like any other.
    paidWith: Object.fromEntries((initialData ? buyersOf(initialData) : []).map(payer => [payer.member_id, savedChoice({ ...payer, given_paise: payer.given }, givenLeft(payer.member_id))])),
  }))
  /** With what was filled in before. */
  const [opened] = useState((): UntouchedExpense => {
    const { expenseDate, ...fields } = kept?.fields ?? {}
    return {
      values: { ...untouched.values, ...fields, ...(expenseDate && { expenseDate: fromDateOnly(expenseDate) }) },
      split: kept?.split ? splitForNow(kept.split, splitMembers.map(({ id }) => id)) : untouched.split,
      payers: kept?.payers ? splitForNow(kept.payers, payerOptions.map(({ id }) => id)) : untouched.payers,
      paidWith: kept?.paidWith ?? untouched.paidWith,
    }
  })
  const form = useForm<ExpenseFormValues>({ resolver: zodResolver(createExpenseSchema), defaultValues: opened.values })
  const { filled, keep, finish, clear } = useExpenseDraft(draftKey, kept, form, untouched)
  const keepSplit = useCallback((state: SplitState) => keep({ split: state }), [keep])
  const keepPayers = useCallback((state: SplitState) => keep({ payers: state }), [keep])
  const [paidWith, setPaidWith] = useState(opened.paidWith)
  const [payerShares, setPayerShares] = useState<{ memberId: string; amountPaise: number }[]>([])
  const choosePaidWith = (memberId: string, choice: PaidWith) => {
    const next = { ...paidWith, [memberId]: choice }
    setPaidWith(next)
    keep({ paidWith: next })
    setProblem('')
  }
  // A person or category can be gone by now, or go while this is open. A list would then show another name than the one that is saved.
  useEffect(() => {
    const lists = { paidByMemberId: payerOptions, categoryId: trip.expense_categories }
    for (const [name, list] of Object.entries(lists) as [keyof typeof lists, { id: string }[]][]) {
      const chosen = form.getValues(name)
      if (chosen && !list.some(({ id }) => id === chosen)) form.setValue(name, null)
    }
  }, [form, payerOptions, trip.expense_categories])
  const paymentSource = useWatch({ control: form.control, name: 'paymentSource' })
  const payerMode = useWatch({ control: form.control, name: 'payerMode' })
  const amountPaise = parseMoneyToPaise(useWatch({ control: form.control, name: 'amountString' }) || '0')
  const payerId = useWatch({ control: form.control, name: 'paidByMemberId' })
  const isPaid = useWatch({ control: form.control, name: 'isPaid' })

  /** What paying will leave in the wallet. A warning when there is not enough. */
  const moneyNote = (): { text: string; warn?: boolean } | null => {
    if (paymentSource !== 'TRIP_WALLET' || !isPaid || !amountPaise) return null
    return amountPaise <= inWallet ? { text: `${money(inWallet - amountPaise)} will be left in the wallet.` } : { text: `This is more than the wallet has (${money(inWallet)}).`, warn: true }
  }
  const note = moneyNote()
  /** Everyone who paid and has given money left. Only they are asked which money it was. */
  const askedPayers = (paymentSource !== 'MEMBER' ? [] : payerMode === 'MULTIPLE' ? payerShares.filter(share => share.amountPaise > 0) : payerId ? [{ memberId: payerId, amountPaise }] : [])
    .flatMap(({ memberId, amountPaise: amount }) => {
      const name = payerOptions.find(({ id }) => id === memberId)?.name
      return name && givenLeft(memberId) > 0 ? [{ memberId, name, amount }] : []
    }).sort((a, b) => a.name.localeCompare(b.name))
  /** Not known on a copy of the event from before a part could be given money. Then nothing is sent, and the server keeps what it has. */
  const isUnknown = (memberId: string) => paidWith[memberId] === untouched.paidWith[memberId] && initialData?.payment_source === 'MEMBER'
    && payersOf(initialData).some(payer => payer.member_id === memberId && payer.given_paise === undefined)
  const withGiven = ({ memberId, amountPaise: amount }: { memberId: string; amountPaise: number }) => ({
    memberId, amountPaise: amount, givenPaise: isUnknown(memberId) ? undefined : paidParts(paidWith[memberId], amount, givenLeft(memberId)).given,
  })

  const save = async (data: ExpenseFormValues) => {
    if (busy.current) return
    const total = parseMoneyToPaise(data.amountString)
    const several = data.paymentSource === 'MEMBER' && data.payerMode === 'MULTIPLE'
    try {
      splitsRef.current?.validate(total)
      if (several) payersRef.current?.validate(total)
      for (const { memberId, name, amount } of askedPayers) {
        const { problem: wrong } = paidParts(paidWith[memberId], amount, givenLeft(memberId))
        if (wrong) throw new Error(paidWithProblem(wrong, name, amount, givenLeft(memberId), trip.currency))
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Check who shares this expense.')
      return
    }
    busy.current = true
    setSaving(true)
    setProblem('')
    try {
      await onSubmit({
        version: editingVersion,
        title: data.title,
        amountPaise: total,
        expenseDate: data.expenseDate,
        paymentSource: data.paymentSource,
        paidByMemberId: data.payerMode === 'SINGLE' ? data.paidByMemberId : undefined,
        payers: data.paymentSource !== 'MEMBER' ? undefined : (several ? payersRef.current?.getSplits() || [] : [{ memberId: data.paidByMemberId!, amountPaise: total }]).map(withGiven),
        splitMethod: splitsRef.current?.isAllAuto() ? 'EQUAL' : 'CUSTOM',
        note: data.note,
        splits: splitsRef.current?.getSplits() || [],
        isPaid: data.isPaid,
        categoryId: data.categoryId,
        // A copy saved before money could be given to people does not say who bought it. Then nothing is sent, and the server keeps what it has.
        cashMemberId: data.paymentSource === 'TRIP_WALLET' && initialData?.payment_source === 'TRIP_WALLET' && initialData.cash_member_id === undefined ? undefined : null,
        receiptUrl: receiptFile ? `${trip.id}/${crypto.randomUUID()}.jpg` : removeExistingReceipt ? null : initialData?.receipt_url,
        receiptFile: receiptFile ?? undefined,
      })
      finish()
      // The page closes now. The button stays off until then, so a second tap cannot save it twice.
    } catch (error) {
      toast({ title: 'Could not save expense', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
      busy.current = false
      setSaving(false)
    }
  }

  const showPhoto = (file?: Blob) => {
    setReceiptFile(file ?? null)
    setPreviewUrl(file ? URL.createObjectURL(file) : null)
  }
  const choosePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    // Closing the picker without a choice keeps the photo that is there.
    if (!file) return
    const turn = ++photoTurn.current
    setPreparing(true)
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Too large')
      const small = await shrinkPhoto(file)
      // Another one was chosen meanwhile, or it was removed.
      if (turn !== photoTurn.current) return
      showPhoto(small)
      const isKept = !!draftKey && await writeDraftPhoto(draftKey, small)
      if (turn === photoTurn.current) keep({ photo: isKept })
    } catch {
      if (turn !== photoTurn.current) return
      toast({ title: 'This photo cannot be used', description: 'Choose a JPEG, PNG or WebP image up to 10 MB.', variant: 'destructive' })
      input.value = ''
    } finally { if (turn === photoTurn.current) setPreparing(false) }
  }
  const removePhoto = () => {
    photoTurn.current += 1
    showPhoto()
    setPreparing(false)
    if (draftKey) { void writeDraftPhoto(draftKey, undefined); keep({ photo: false }) }
    if (receiptInputRef.current) receiptInputRef.current.value = ''
  }
  // The photo of an unfinished expense.
  useEffect(() => {
    if (!kept?.photo || !draftKey) return
    const turn = ++photoTurn.current
    void readDraftPhoto(draftKey).then(file => {
      if (turn !== photoTurn.current) return
      showPhoto(file)
      setPreparing(false)
      if (!file) keep({ photo: false })
    })
  }, [kept, draftKey, keep])
  const showSplit = useCallback((summary: SplitSummary) => { setSplit(summary); setProblem('') }, [])
  const clearProblem = useCallback(() => setProblem(''), [])

  const splitText = () => {
    if (!split?.people) return 'Tick who shares this'
    const people = `Split by ${split.people}`
    if (!amountPaise) return people
    if (split.left) return split.left > 0 ? `${people} · ${money(split.left)} not shared yet` : `${people} · ${money(-split.left)} too much`
    return split.each === null ? `${people} · custom amounts` : `${people} · ${split.exact ? '' : 'about '}${money(split.each)} each`
  }
  const savedReceipt = initialData?.receipt_url && !receiptFile ? initialData.receipt_url : null
  const canClear = draft && (filled || receiptFile)

  const header = (
    <PageHeader title={pageTitle} description={canClear && kept && 'Kept from before, not saved yet'} onBack={{ label: 'Cancel expense editing', go: onCancel }}>
      {canClear && <Button type="button" variant="outline" size="sm" disabled={saving || preparing} onClick={() => clear(receiptFile, draft.open)}><Eraser /> Clear</Button>}
      {initialData && <Button variant="outline" size="sm" asChild>
        <Link to="/trips/$tripId/activity" params={{ tripId: trip.id }} search={{ expense: initialData.id }}><History /> History</Link>
      </Button>}
    </PageHeader>
  )
  if (!splitMembers.length) return (
    <div className="mx-auto max-w-5xl space-y-4">
      {header}
      <EmptyState icon={UserPlus} title="Add the people first" action={<Button asChild><Link to="/trips/$tripId/members" params={{ tripId: trip.id }}>Go to Members</Link></Button>}>An expense is split between the people in the event.</EmptyState>
    </div>
  )

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {header}
      <Form {...form}>
        {/* React also passes on submits from forms in pop-ups opened here, such as Manage Categories. Those must not save the expense. */}
        <form noValidate onSubmit={event => { if (event.target === event.currentTarget) void form.handleSubmit(save)(event) }} className="space-y-4">
          <div className="grid items-start gap-4 lg:grid-cols-2 lg:grid-rows-[auto_1fr]">
            <Card className="min-w-0 space-y-3.5 p-4 md:space-y-4 md:p-5">
              <FormField control={form.control} name="amountString" render={({ field }) => (
                <FormItem>
                  <div className="flex items-center justify-between gap-3">
                    <FormLabel>Amount</FormLabel>
                    <FormField control={form.control} name="isPaid" render={({ field: status }) => (
                      <Segmented label="Status" value={status.value ? 'PAID' : 'ESTIMATED'} onChange={value => status.onChange(value === 'PAID')}
                        options={[{ value: 'PAID', label: 'Paid', icon: <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" /> }, { value: 'ESTIMATED', label: 'Estimated', icon: <Clock aria-hidden="true" className="h-4 w-4 shrink-0" /> }]} />
                    )} />
                  </div>
                  <div className="flex h-14 items-center gap-2 rounded-xl border border-input bg-background px-4 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
                    <span aria-hidden="true" className="text-3xl font-bold text-muted-foreground">₹</span>
                    <FormControl><input {...field} aria-label="Total Amount" type="number" inputMode="decimal" step="0.01" min="0" placeholder="0" autoFocus={!initialData && !kept} autoComplete="off" onWheel={event => event.currentTarget.blur()}
                      className="h-full w-full min-w-0 bg-transparent text-3xl font-black tabular-nums outline-none [appearance:textfield] placeholder:text-muted-foreground/60 focus-visible:outline-none [&::-webkit-inner-spin-button]:appearance-none" /></FormControl>
                  </div>
                  <FormMessage />
                </FormItem>
              )} />
              {!isPaid && <p className="text-xs text-warning">An estimate does not change the wallet or anyone's balance until it is marked paid.</p>}

              <FormField control={form.control} name="title" render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl><Input placeholder="For example, Dinner" autoComplete="off" enterKeyHint="done" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <div className="grid gap-3.5 min-[360px]:grid-cols-2 min-[360px]:gap-x-3">
                <FormField control={form.control} name="categoryId" render={({ field }) => (
                  <FormItem>
                    <div className="flex min-h-4 items-center justify-between gap-2">
                      <FormLabel>Category</FormLabel>
                      <ManageCategoriesModal tripId={trip.id} trigger={<Button type="button" variant="link" size="sm" className="-my-4 px-0 text-xs">Manage</Button>} />
                    </div>
                    <div className="relative">
                      <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 z-10 h-3 w-3 -translate-y-1/2 rounded-full bg-muted-foreground/40" style={{ backgroundColor: trip.expense_categories.find(category => category.id === field.value)?.color }} />
                      <FormControl><Select {...field} value={field.value || ''} className="pl-8 pr-8" onChange={event => field.onChange(event.target.value || null)}>
                        <option value="">None</option>
                        {trip.expense_categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                      </Select></FormControl>
                    </div>
                  </FormItem>
                )} />
                <FormField control={form.control} name="expenseDate" render={({ field: { value, onChange, ...field } }) => (
                  <FormItem>
                    <FormLabel className="flex min-h-4 items-center">Date</FormLabel>
                    <FormControl><Input type="date" {...field} value={value ? toDateOnly(value) : ''} className="px-2.5" onChange={event => { if (event.target.value) onChange(fromDateOnly(event.target.value)) }} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </Card>

            <div className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
              <Card className="space-y-3 p-4 md:p-5">
                <FormField control={form.control} name="paymentSource" render={({ field }) => (
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-base font-bold tracking-tight">Paid by</h2>
                    <Segmented label="Paid by" value={field.value} onChange={field.onChange}
                      options={[{ value: 'TRIP_WALLET', label: 'Wallet', icon: <Wallet aria-hidden="true" className="h-4 w-4 shrink-0" /> }, { value: 'MEMBER', label: 'Member', icon: <User aria-hidden="true" className="h-4 w-4 shrink-0" /> }]} />
                  </div>
                )} />

                {paymentSource === 'MEMBER' && <>
                  <FormField control={form.control} name="payerMode" render={({ field }) => (
                    <Segmented label="How many people paid" value={field.value} onChange={field.onChange} options={[{ value: 'SINGLE', label: 'One person' }, { value: 'MULTIPLE', label: 'Several people' }]} />
                  )} />
                  {payerMode === 'SINGLE' ? (
                    <FormField control={form.control} name="paidByMemberId" render={({ field }) => (
                      <FormItem className={ONE_LINE}>
                        <FormLabel className="shrink-0">Who paid?</FormLabel>
                        <FormControl><Select {...field} value={field.value || ''}>
                          <option value="" disabled>Choose a person</option>
                          <MemberOptions members={payerOptions} />
                        </Select></FormControl>
                        <FormMessage className="basis-full" />
                      </FormItem>
                    )} />
                  ) : (
                    <SplitSelector ref={payersRef} title="Who Paid" amountPaise={amountPaise} currency={trip.currency} members={payerOptions} start={opened.payers} onChange={keepPayers} onSummary={clearProblem} onShares={setPayerShares} />
                  )}
                  {askedPayers.map(({ memberId, name, amount }) => (
                    <PaidWithFields key={memberId} name={name} named={payerMode === 'MULTIPLE'} amount={amount} left={givenLeft(memberId)} currency={trip.currency} isPaid={isPaid} choice={paidWith[memberId]} onChange={choice => choosePaidWith(memberId, choice)} />
                  ))}
                </>}
                {note && <p role="status" className={cn('text-xs', note.warn ? 'font-medium text-warning' : 'text-muted-foreground')}>{note.text}</p>}
              </Card>

              <Card className="p-4 md:p-5">
                <SplitSelector ref={splitsRef} title="Split Between" heading="Split between" amountPaise={amountPaise} currency={trip.currency} members={splitMembers} groups={trip.trip_member_groups} showGroups withNewPeople={!start} start={opened.split} onChange={keepSplit} onSummary={showSplit} />
              </Card>
            </div>

            <Card className="min-w-0 space-y-4 p-4 md:p-5">
              <FormField control={form.control} name="note" render={({ field }) => (
                <FormItem>
                  <FormLabel>Note <span className="font-normal text-muted-foreground">(optional)</span></FormLabel>
                  <FormControl><Textarea aria-label="Note" placeholder="Anything to remember" autoComplete="off" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span aria-hidden="true" className="block text-sm font-medium">Photo of the bill</span>
                    {savedReceipt && removeExistingReceipt
                      ? <p role="status" className="text-xs text-warning">It will be removed when you save.</p>
                      : preparing ? <p id="receipt-help" role="status" className="text-xs text-muted-foreground">Getting the photo ready...</p>
                      : <p id="receipt-help" className="text-xs text-muted-foreground">JPEG, PNG or WebP, up to 10 MB</p>}
                  </div>
                  <input type="file" id="receipt-image" ref={receiptInputRef} aria-label="Receipt image" aria-describedby="receipt-help" accept="image/jpeg,image/png,image/webp" onChange={event => { void choosePhoto(event) }} className="peer sr-only" />
                  <Label htmlFor="receipt-image" className={cn(buttonVariants({ variant: 'outline' }), 'shrink-0 cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-ring')}><ImagePlus /> {receiptFile || savedReceipt ? 'Change' : 'Add photo'}</Label>
                </div>
                {previewUrl && <img src={previewUrl} alt="Receipt preview" className="max-h-56 w-full rounded-xl border border-border bg-muted object-contain" />}
                {(previewUrl || savedReceipt) && <div className="flex flex-wrap items-center gap-2">
                  {previewUrl && <Button type="button" variant="outline" className="text-negative hover:text-negative" onClick={removePhoto}><Trash2 /> Remove selected image</Button>}
                  {savedReceipt && !removeExistingReceipt && <>
                    <ReceiptViewer receipt={savedReceipt} tripId={trip.id} title={initialData!.title} />
                    <Button type="button" variant="outline" className="text-negative hover:text-negative" onClick={() => setRemoveExistingReceipt(true)}><Trash2 /> Remove receipt</Button>
                  </>}
                  {savedReceipt && removeExistingReceipt && <Button type="button" variant="outline" onClick={() => setRemoveExistingReceipt(false)}><Undo2 /> Keep the receipt</Button>}
                </div>}
              </div>
            </Card>
          </div>

          <div data-action-bar className="sticky bottom-0 z-20 -mx-4 !-mb-6 border-t border-border bg-raised px-4 py-3 md:bottom-2 md:mx-0 md:!mb-0 md:rounded-2xl md:border md:shadow-lg">
            {problem && <p role="alert" className="mb-2 text-sm font-medium text-destructive">{problem}</p>}
            <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1 text-xs leading-snug text-muted-foreground md:text-sm">
                <strong className="block text-base tabular-nums text-foreground md:text-lg">{money(amountPaise)}</strong>
                <span className={cn(split && (split.left || !split.people) && 'text-warning')}>{splitText()}</span>
              </p>
              <Button type="button" variant="outline" size="lg" className="max-md:hidden" onClick={onCancel}>Cancel</Button>
              <Button type="submit" size="lg" disabled={saving || preparing} className="shrink-0">{saving ? 'Saving...' : submitLabel}</Button>
            </div>
          </div>
        </form>
      </Form>
    </div>
  )
}
