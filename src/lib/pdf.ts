import jsPDF from 'jspdf'
import autoTable, { type UserOptions } from 'jspdf-autotable'
import { format } from 'date-fns'
import { fromDateOnly } from './dates'
import { NO_MONEY, type PersonWallet } from './cash'
import { addsUp, closingSheet } from './closing'
import { moneyBoard, type MoneyView, type Position } from './expected'
import { buyersOf } from './expense-list'
import { exportFilename } from './export'
import { formatMoney } from './money'
import { isOwn, MONEY_LABEL, MONEY_SIGN, moneyHistory, passbook, type MoneyEntry, type MoneyKind } from './member-money'
import { isSponsor, sponsorGave } from './sponsors'
import type { Expense, TripDetails, TripMember } from '@/types/trip'

const INK: [number, number, number] = [31, 36, 51]
const MUTED: [number, number, number] = [94, 103, 121]
const PURPLE: [number, number, number] = [102, 66, 190]
const MARGIN = 14
type ReportOptions = { generatedAt?: Date }
let fontPromise: Promise<string[]> | undefined

async function loadFonts() {
  fontPromise ??= Promise.all(['Regular', 'Bold'].map(async weight => {
    const response = await fetch(`${import.meta.env.BASE_URL}fonts/NotoSans-${weight}.ttf`)
    if (!response.ok) throw new Error('PDF fonts could not load. Check your connection and try again.')
    const bytes = new Uint8Array(await response.arrayBuffer())
    let binary = ''
    for (let index = 0; index < bytes.length; index += 8192) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
    }
    return btoa(binary)
  })).catch(error => { fontPromise = undefined; throw error })
  return fontPromise
}

export function formatPDFMoney(paise: number, currency = 'INR') {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency, currencyDisplay: 'symbol', minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(paise / 100)
}

const expenseStatus = (expense: Expense) => expense.is_paid === false ? 'Estimated' : 'Paid'
const activeExpenses = (expenses: Expense[]) => expenses.filter(expense => expense.status !== 'VOIDED')
const dateLabel = (date: string) => format(fromDateOnly(date), 'dd MMM yyyy')
const sum = (expenses: Expense[]) => expenses.reduce((total, expense) => total + expense.amount_paise, 0)
const nameOf = (members: TripMember[], id: string | null) => members.find(member => member.id === id)?.name || 'Unknown member'

function paymentLabel(expense: Expense, trip: TripDetails) {
  return buyersOf(expense).map(payer => `${nameOf(trip.trip_members, payer.member_id)}: ${formatPDFMoney(payer.amount_paise, trip.currency)}`).join('\n')
    || (expense.payment_source === 'TRIP_WALLET' ? 'Shared wallet' : 'Unknown member')
}

/** The exact amount, in the words of the Members page. */
function positionOf(member: TripMember, wallet: PersonWallet, { toPay, toGive, toReturn }: Position): { text: string; amount: number } {
  if (isSponsor(member)) return { text: 'Gave', amount: sponsorGave(wallet) }
  return toPay > 0 ? { text: 'Owes', amount: toPay } : toGive > 0 ? { text: 'Gets back', amount: toGive } : toReturn > 0 ? { text: 'Gives', amount: toReturn } : { text: 'Settled', amount: 0 }
}

async function report(trip: TripDetails, title: string, landscape: boolean, options: ReportOptions) {
  const fonts = await loadFonts()
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', compress: true })
  for (const [index, weight] of ['normal', 'bold'].entries()) {
    doc.addFileToVFS(`NotoSans-${weight}.ttf`, fonts[index]!)
    doc.addFont(`NotoSans-${weight}.ttf`, 'NotoSans', weight)
  }
  const generatedAt = options.generatedAt || new Date()
  doc.setCreationDate(generatedAt)
  doc.setProperties({ title: `${title} - ${trip.name}`, subject: 'SplitSync expense report', author: 'SplitSync', creator: 'SplitSync' })
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()
  const contentWidth = width - MARGIN * 2
  doc.setFont('NotoSans', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(...PURPLE)
  doc.text('SplitSync', MARGIN, 16)
  doc.setFont('NotoSans', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...MUTED)
  doc.text(`${trip.currency} · ${title}`, width - MARGIN, 16, { align: 'right' })
  doc.setFont('NotoSans', 'bold')
  doc.setFontSize(23)
  doc.setTextColor(...INK)
  const nameLines: string[] = doc.splitTextToSize(trip.name, contentWidth)
  doc.text(nameLines, MARGIN, 29)
  let y = 29 + (nameLines.length - 1) * 9 + 8
  doc.setFont('NotoSans', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...MUTED)
  const period = [trip.start_date, trip.end_date].filter((value): value is string => !!value).map(dateLabel).join(' - ')
  doc.text(period ? `Dates: ${period}` : 'Dates: not set', MARGIN, y)
  y += 7

  const paragraph = (text: string) => {
    doc.setFont('NotoSans', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...MUTED)
    const lines: string[] = doc.splitTextToSize(text, contentWidth)
    if (y + lines.length * 4.5 > height - 22) { doc.addPage(); y = 27 }
    doc.text(lines, MARGIN, y)
    y += lines.length * 4.5 + 4
  }
  const cards = (items: { label: string; amount: number }[]) => {
    const gap = 4
    const cardWidth = (contentWidth - gap * (items.length - 1)) / items.length
    items.forEach((item, index) => {
      const x = MARGIN + index * (cardWidth + gap)
      doc.setFillColor(246, 244, 251)
      doc.roundedRect(x, y, cardWidth, 24, 2, 2, 'F')
      doc.setFont('NotoSans', 'normal')
      doc.setFontSize(8)
      doc.setTextColor(...MUTED)
      doc.text(item.label, x + 4, y + 7)
      doc.setFont('NotoSans', 'bold')
      doc.setFontSize(16)
      doc.setTextColor(...INK)
      const value = formatPDFMoney(item.amount, trip.currency)
      while (doc.getTextWidth(value) > cardWidth - 8 && doc.getFontSize() > 8) doc.setFontSize(doc.getFontSize() - 1)
      doc.text(value, x + 4, y + 18)
    })
    y += 32
  }
  const table = (settings: UserOptions) => {
    autoTable(doc, {
      startY: y, margin: { top: 27, bottom: 21, left: MARGIN, right: MARGIN },
      theme: 'plain', rowPageBreak: 'avoid',
      styles: { font: 'NotoSans', fontSize: 8.5, textColor: INK, cellPadding: 3, overflow: 'linebreak', valign: 'top', lineColor: [229, 231, 238], lineWidth: { bottom: 0.15 } },
      headStyles: { fillColor: PURPLE, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
      alternateRowStyles: { fillColor: [249, 249, 252] },
      // Names of columns stand above their amounts.
      didParseCell: ({ section, column, cell }) => { if (section === 'head') cell.styles.halign = settings.columnStyles?.[column.index]?.halign ?? 'left' },
      ...settings,
    })
    y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8
  }
  const finish = () => {
    const pages = doc.getNumberOfPages()
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page)
      doc.setFont('NotoSans', 'normal')
      doc.setFontSize(7.5)
      doc.setTextColor(...MUTED)
      if (page > 1) {
        doc.setFont('NotoSans', 'bold')
        doc.text('SplitSync', MARGIN, 15)
        doc.setFont('NotoSans', 'normal')
        doc.text(title, width - MARGIN, 15, { align: 'right' })
        doc.setDrawColor(229, 231, 238)
        doc.line(MARGIN, 20, width - MARGIN, 20)
      }
      doc.setDrawColor(229, 231, 238)
      doc.line(MARGIN, height - 16, width - MARGIN, height - 16)
      doc.text(`Generated ${generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`, MARGIN, height - 10)
      doc.text(`Page ${page} of ${pages}`, width - MARGIN, height - 10, { align: 'right' })
    }
    return doc
  }
  return { cards, paragraph, table, finish }
}

/** With each person's share the pages are wide, to make room for one more column. */
export async function buildExpensesPDF(trip: TripDetails, expenses: Expense[], withShares: boolean, options: ReportOptions = {}) {
  const selected = activeExpenses(expenses)
  const paid = selected.filter(expense => expense.is_paid !== false)
  const estimated = selected.filter(expense => expense.is_paid === false)
  const pdf = await report(trip, 'Expense report', withShares, options)
  pdf.cards([
    { label: `Paid expenses (${paid.length})`, amount: sum(paid) },
    { label: `Estimated expenses (${estimated.length})`, amount: sum(estimated) },
    { label: 'Total of selected expenses', amount: sum(selected) },
  ])
  pdf.paragraph(`${selected.length} of ${activeExpenses(trip.expenses).length} expenses included, in the selected order. Estimates are planned costs and do not affect current balances. Payment sources for estimates are planned.`)
  if (!selected.length) pdf.paragraph('No expenses in this selection.')
  else pdf.table({
    head: [['Date', 'Expense / category / note', 'Status', 'Amount', 'Paid by / planned source', ...(withShares ? ['Member shares'] : [])]],
    body: selected.map(expense => [
      dateLabel(expense.expense_date),
      [expense.title, trip.expense_categories.find(category => category.id === expense.category_id)?.name || 'Uncategorized', expense.note].filter(Boolean).join('\n'),
      expenseStatus(expense), formatPDFMoney(expense.amount_paise, trip.currency), paymentLabel(expense, trip),
      ...(withShares ? [expense.expense_splits.map(split => `${nameOf(trip.trip_members, split.member_id)}: ${formatPDFMoney(split.amount_paise, trip.currency)}`).join('\n') || 'No shares recorded'] : []),
    ]),
    columnStyles: withShares
      ? { 0: { cellWidth: 25 }, 1: { cellWidth: 59 }, 2: { cellWidth: 24 }, 3: { cellWidth: 33, halign: 'right' }, 4: { cellWidth: 61 }, 5: { cellWidth: 'auto' } }
      : { 0: { cellWidth: 25 }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 23 }, 3: { cellWidth: 32, halign: 'right' }, 4: { cellWidth: 48 } },
  })
  return pdf.finish()
}

export async function buildMembersPDF(trip: TripDetails, members: TripMember[], view: MoneyView, options: ReportOptions = {}) {
  const board = moneyBoard(trip, view)
  const people = members.filter(member => !isSponsor(member)).length
  const sponsors = members.length - people
  const pdf = await report(trip, 'Member balances', false, options)
  pdf.cards([
    { label: 'Paid expenses', amount: sum(activeExpenses(trip.expenses).filter(expense => expense.is_paid !== false)) },
    { label: 'In the shared wallet', amount: board.inWallet },
    ...(board.withPeople.amount > 0 ? [{ label: 'With people, not spent yet', amount: board.withPeople.amount }] : []),
  ])
  pdf.paragraph(`${people} ${people === 1 ? 'member' : 'members'}${sponsors ? ` and ${sponsors} ${sponsors === 1 ? 'sponsor' : 'sponsors'}` : ''} included. ${view === 'PER_HEAD' ? 'Everyone pays the amount per head, or their share when that is more.' : 'Everyone pays their share of the paid expenses.'}${sponsors ? ' What sponsors gave lowers each share.' : ''} Estimated and voided entries are excluded.`)
  if (!members.length) pdf.paragraph('No members yet.')
  else pdf.table({
    head: [['Member', 'Own money paid', 'Added to wallet', view === 'PER_HEAD' ? 'Should pay' : 'Expense share', 'Amount', 'Position']],
    body: members.map(member => {
      const wallet = board.wallets[member.id] || NO_MONEY
      const position = board.positions[member.id]!
      const { text, amount } = positionOf(member, wallet, position)
      return [
        [member.name, member.sponsor_label, member.status === 'INACTIVE' && 'Inactive', position.holding > 0 && `${formatPDFMoney(position.holding, trip.currency)} given money left`].filter(Boolean).join('\n'), formatPDFMoney(wallet.own, trip.currency),
        formatPDFMoney(wallet.added - wallet.takenOut, trip.currency), formatPDFMoney(position.needed, trip.currency),
        formatPDFMoney(amount, trip.currency), text,
      ]
    }),
    columnStyles: { 0: { cellWidth: 37 }, 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { cellWidth: 22 } },
  })
  pdf.paragraph(`Amount = own money paid + added to wallet - ${view === 'PER_HEAD' ? 'should pay' : 'expense share'}. Someone who has given money left also gives that back, less what they paid extra. What they still owe comes on top of it.`)
  return pdf.finish()
}

export async function buildMemberPDF(trip: TripDetails, member: TripMember, view: MoneyView, options: ReportOptions = {}) {
  const board = moneyBoard(trip, view)
  const wallet = board.wallets[member.id]!
  const position = board.positions[member.id]!
  const pdf = await report(trip, 'Member statement', false, options)
  pdf.paragraph(`Statement for ${member.name}${member.status === 'INACTIVE' ? ' (inactive)' : ''}`)
  const { text, amount } = positionOf(member, wallet, position)
  const sponsor = isSponsor(member)
  pdf.cards([
    { label: sponsor ? 'Gave' : 'Own money paid', amount: sponsor ? amount : wallet.putIn },
    ...(sponsor ? [] : [{ label: position.needed > wallet.share ? 'Amount per head' : 'Share of the costs', amount: position.needed }]),
    ...(wallet.given > 0 ? [{ label: 'Given money', amount: wallet.given }, { label: 'Given money left', amount: wallet.inHand }] : []),
  ])
  const exact = (paise: number) => formatPDFMoney(paise, trip.currency)
  const above = Math.max(wallet.putIn - position.needed, 0)
  pdf.paragraph([
    sponsor ? `Gave ${exact(amount)} to the event.` : `Result: ${text.toLowerCase()}${amount ? ` ${exact(amount)}` : ''}.`,
    !sponsor && wallet.inHand > 0 && `To settle: ${exact(wallet.inHand)} given money left${position.toPay > 0 ? ` + ${exact(position.toPay)} left to pay` : above > 0 ? ` - ${exact(above)} paid extra` : ''}.`,
    !sponsor && position.needed > wallet.share && `The share of the costs so far is ${exact(wallet.share)}.`,
    wallet.sponsored > 0 && `Their expenses come to ${exact(wallet.costs)}, and sponsors pay ${exact(wallet.sponsored)} of that.`,
    'Own money is what was added to the wallet and what was paid from their own pocket. Given money is wallet money to buy things for the event, and is never counted as paid by them.',
  ].filter(Boolean).join(' '))
  // The font has no real minus sign, so it is a hyphen here.
  const signed = (kind: MoneyKind, paise: number) => `${MONEY_SIGN[kind] === '+' ? '+' : '-'}${exact(paise)}`
  // The table of given money does not have to say again which money paid.
  const about = ({ kind, text: note, expenseId }: MoneyEntry) => expenseId ? [note, kind !== 'SPEND' && MONEY_LABEL[kind]] : [MONEY_LABEL[kind], note]
  const entryTable = (title: string, entries: (MoneyEntry & { left?: number })[]) => {
    const withLeft = entries[0]?.left !== undefined
    pdf.table({
      head: [['Date', title, 'Amount', ...(withLeft ? ['Left'] : [])]],
      body: entries.map(entry => [
        format(entry.day, 'dd MMM yyyy'), about(entry).filter(Boolean).join('\n'), signed(entry.kind, entry.amount), ...(withLeft ? [exact(entry.left!)] : []),
      ]),
      columnStyles: { 0: { cellWidth: 26 }, 2: { cellWidth: 34, halign: 'right' }, ...(withLeft && { 3: { cellWidth: 34, halign: 'right' as const } }) },
    })
  }
  const own = moneyHistory(trip, member.id).filter(isOwn)
  const given = passbook(trip, member.id)
  if (own.length) entryTable('Own money', own)
  if (given.length) entryTable('Given money', given)
  const expenses = activeExpenses(trip.expenses).flatMap(expense => {
    const share = expense.expense_splits.find(split => split.member_id === member.id)
    return share ? [{ expense, share: share.amount_paise }] : []
  })
  if (!expenses.length) pdf.paragraph('No share in any expense yet.')
  else {
    pdf.table({
      head: [['Date', 'Share of the costs', 'Status', 'Total', 'Share']],
      body: expenses.map(({ expense, share }) => [dateLabel(expense.expense_date), expense.title, expenseStatus(expense), exact(expense.amount_paise), exact(share)]),
      columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 60 }, 2: { cellWidth: 24 }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    })
    if (expenses.some(({ expense }) => expense.is_paid === false)) pdf.paragraph('Estimated rows are planned, and not part of any amount above.')
  }
  return pdf.finish()
}

/** The closing sheet with the name of everyone, to keep or to hand out. */
export async function buildClosingPDF(trip: TripDetails, options: ReportOptions = {}) {
  const sheet = closingSheet(trip)
  const { result, board } = sheet
  const exact = (paise: number) => formatPDFMoney(paise, trip.currency)
  // Like on the page: what really has to be paid, in whole rupees where the event rounds.
  const money = (paise: number) => formatMoney(paise, trip.currency)
  const rounded = (trip.rounding_mode || 'PAISE') !== 'PAISE'
  const count = (people: number) => `${people} ${people === 1 ? 'person' : 'people'}`
  const names = (people: TripMember[]) => people.map(({ name }) => name).join(', ')
  const pdf = await report(trip, 'Closing sheet', false, options)
  pdf.cards([{ label: `Spent, ${sheet.expenses} ${sheet.expenses === 1 ? 'expense' : 'expenses'}`, amount: sheet.spent }, ...(sheet.sponsorUsed > 0 ? [{ label: 'Paid by sponsors', amount: sheet.sponsorUsed }] : []), { label: 'In the wallet now', amount: result.wallet }])
  pdf.paragraph([trip.closed_at ? `Closed on ${format(new Date(trip.closed_at), 'dd MMM yyyy')}.` : 'This event is not closed yet, so the amounts can still change.', `${sheet.settled} of ${count(sheet.people)} settled.`, 'Everyone pays their share of the real costs. Sponsor money lowers the shares.'].join(' '))
  const amounts = { halign: 'right' as const, cellWidth: 32 }
  const line = (label: string, before: number, after: number, sign = '') => [label, ...(rounded ? [`${sign}${exact(before)}`] : []), `${sign}${money(after)}`]
  pdf.table({
    head: [['Result', ...(rounded ? ['Exact', 'Rounded'] : ['Amount'])]],
    body: [
      line('In the wallet now', result.wallet, result.wallet), line(`To collect, ${count(result.collect.people)}`, result.collect.exact, result.collect.amount, '+'),
      ...(result.hold.people ? [line(`Event money to return, ${count(result.hold.people)}`, result.hold.exact, result.hold.amount, '+')] : []),
      line(`To give back, ${count(result.give.people)}`, result.give.exact, result.give.amount, '-'), line('Left at the end', result.left.exact, result.left.amount),
    ],
    columnStyles: { 1: amounts, 2: amounts },
  })
  if (!addsUp(sheet)) pdf.paragraph(`This does not add up: ${exact(Math.abs(result.left.exact - sheet.sponsorMoney + sheet.sponsorUsed))} was spent that nobody has to pay for.`)
  if (sheet.costs.length) pdf.table({
    head: [['What it cost', 'People', 'Costs', 'Sponsors', 'Share of each']],
    body: sheet.costs.map(({ name, people, costs, sponsored, share, lowest, highest }) => [[name, names(people)].filter(Boolean).join('\n'), String(people.length), exact(costs), exact(-sponsored).replace('-', sponsored ? '-' : ''),
      highest - lowest > sheet.expenses + 1 ? `${exact(lowest)} to ${exact(highest)}` : exact(share)]),
    columnStyles: { 0: { cellWidth: 62 }, 1: { cellWidth: 16, halign: 'right' }, 2: amounts, 3: amounts, 4: { halign: 'right' } },
  })
  if (sheet.collect.length) pdf.table({
    head: [['To collect', 'Paid', 'Share', 'Each pays']],
    body: sheet.collect.map(({ name, people, putIn, share, amount }) => [[name && `${name}, ${count(people.length)}`, names(people)].filter(Boolean).join('\n'), exact(putIn), exact(share), money(amount)]),
    columnStyles: { 1: amounts, 2: amounts, 3: amounts },
  })
  if (sheet.give.length) pdf.table({
    head: [['To give back', 'Paid', 'Share', 'Gets back']],
    body: sheet.give.map(({ member, putIn, share, kept, amount }) => [[member.name, kept > 0 && `${exact(kept)} in hand already`].filter(Boolean).join('\n'), exact(putIn), exact(share), money(amount)]),
    columnStyles: { 1: amounts, 2: amounts, 3: amounts },
  })
  if (sheet.hold.length) pdf.table({
    head: [['Event money to return', 'Got', 'Spent', 'Returns']],
    body: sheet.hold.map(({ member, given, spent, amount }) => [member.name, exact(given), exact(spent), money(amount)]), columnStyles: { 1: amounts, 2: amounts, 3: amounts },
  })
  if (sheet.days.length) pdf.table({
    head: [['How the costs grew', 'Spent', ...sheet.columns]],
    body: sheet.days.map(({ day, spent, shares }) => [dateLabel(day), exact(spent), ...shares.map(exact)]), columnStyles: Object.fromEntries([1, 2, 3, 4].map(index => [index, { halign: 'right' as const }])),
  })
  if (sheet.sponsors.length) pdf.table({ head: [['Sponsors', 'Gave']], body: sheet.sponsors.map(({ member, gave }) => [member.name, exact(gave)]), columnStyles: { 1: amounts } })
  const rest = [sheet.done.length > 0 && `Settled: ${names(sheet.done.map(({ member }) => member))}.`, sheet.absent.length > 0 && `Did not take part: ${names(sheet.absent)}.`].filter(Boolean)
  if (rest.length) pdf.paragraph(rest.join(' '))
  if (board.withPeople.amount > 0) pdf.paragraph('Event money is wallet money that people got to buy things with. It is never counted as paid by them.')
  return pdf.finish()
}

export async function exportClosingPDF(trip: TripDetails) {
  const doc = await buildClosingPDF(trip)
  doc.save(exportFilename(`${trip.name}-closing`, 'pdf'))
}

export async function exportExpensesPDF(trip: TripDetails, expenses: Expense[], withShares: boolean) {
  const doc = await buildExpensesPDF(trip, expenses, withShares)
  doc.save(exportFilename(`${trip.name}-expenses`, 'pdf'))
}

export async function exportMembersPDF(trip: TripDetails, members: TripMember[], view: MoneyView) {
  const doc = await buildMembersPDF(trip, members, view)
  doc.save(exportFilename(`${trip.name}-balances`, 'pdf'))
}

export async function exportUserReportPDF(trip: TripDetails, member: TripMember, view: MoneyView) {
  const doc = await buildMemberPDF(trip, member, view)
  doc.save(exportFilename(`${trip.name}-${member.name}`, 'pdf'))
}
