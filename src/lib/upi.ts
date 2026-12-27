import { parseMoneyToPaise } from './money'

export const UPI_MIN_PAISE = 100
export const UPI_MAX_PAISE = 10_000_000
export const UPI_NOTE_LENGTH = 80

/** Matches the check in the database. */
export const isUpiId = (value: string) => /^[A-Za-z0-9._-]{2,255}@[A-Za-z][A-Za-z0-9.-]{1,63}$/.test(value)

export function upiAmountError(amountPaise: number): string | undefined {
  if (amountPaise < UPI_MIN_PAISE) return 'Enter an amount of at least ₹1, with at most two decimal places.'
  if (amountPaise > UPI_MAX_PAISE) return 'Enter an amount up to ₹1,00,000.'
  return undefined
}

export const parseUpiAmount = (value: string) => parseMoneyToPaise(value.replaceAll(',', ''))

/** Shows 1,500.50 rather than 1,500.5, because people compare this with their UPI app. */
export const formatUpiAmount = (amountPaise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: amountPaise % 100 ? 2 : 0 }).format(amountPaise / 100)

export function upiPaymentLink({ upiId, payeeName, amountPaise, note }: { upiId: string; payeeName: string; amountPaise: number; note?: string }): string {
  if (!isUpiId(upiId)) throw new Error('Invalid UPI ID')
  if (upiAmountError(amountPaise) || !Number.isSafeInteger(amountPaise)) throw new Error('Invalid UPI amount')
  const amount = `${Math.floor(amountPaise / 100)}.${String(amountPaise % 100).padStart(2, '0')}`
  // The ID is already limited to safe characters; UPI apps expect its @ unescaped and spaces as %20.
  const fields = [`pa=${upiId}`, `pn=${encodeURIComponent(payeeName.trim())}`, `am=${amount}`, 'cu=INR']
  if (note?.trim()) fields.push(`tn=${encodeURIComponent(note.trim())}`)
  return `upi://pay?${fields.join('&')}`
}

/** The words sent along with a payment link or QR image. */
export const upiMessage = (amountPaise: number, note: string, eventName: string) => `Pay ${formatUpiAmount(amountPaise)} for ${note.trim() || eventName}`
