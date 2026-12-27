import { parseMoneyToPaise } from './money'

export const UPI_MIN_PAISE = 100
export const UPI_MAX_PAISE = 10_000_000
export const UPI_NOTE_LENGTH = 80
/** UPI apps pay at most this much from a saved picture of a personal QR code. */
const UPI_PICTURE_LIMIT_PAISE = 200_000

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

interface UpiPayment { upiId: string; payeeName: string; amountPaise: number; note?: string }

const typeAmount = (amountPaise: number) => amountPaise > UPI_PICTURE_LIMIT_PAISE

function upiUri({ upiId, payeeName, amountPaise, note }: UpiPayment, withAmount: boolean): string {
  if (!isUpiId(upiId)) throw new Error('Invalid UPI ID')
  if (upiAmountError(amountPaise) || !Number.isSafeInteger(amountPaise)) throw new Error('Invalid UPI amount')
  const amount = `${Math.floor(amountPaise / 100)}.${String(amountPaise % 100).padStart(2, '0')}`
  // The ID is already limited to safe characters; UPI apps expect its @ unescaped and spaces as %20.
  // Omit `mc` for personal VPAs (matches standard personal GPay/PhonePe QR codes). Do not set `mc=0000` or fake a merchant
  // MCC: `mc=0000` causes apps like slice to disable wallet/card sources as non-merchant, while fake MCCs violate NPCI rules.
  const fields = [`pa=${upiId}`, `pn=${encodeURIComponent(payeeName.trim())}`, ...(withAmount ? [`am=${amount}`] : []), 'cu=INR']
  if (note?.trim()) fields.push(`tn=${encodeURIComponent(note.trim())}`)
  return `upi://pay?${fields.join('&')}`
}

/** For the pay button and the QR code on the payment page, which people scan with a camera. Some UPI apps block P2P intent links by policy, so the page also offers Copy UPI ID. */
export const upiPaymentLink = (payment: UpiPayment) => upiUri(payment, true)

/** For the QR picture that is sent or saved, and so may be opened from the gallery. Above the limit people type the amount themselves. */
export const upiPictureLink = (payment: UpiPayment) => upiUri(payment, !typeAmount(payment.amountPaise))
export const upiPictureHint = (amountPaise: number) => typeAmount(amountPaise) ? `Scan, then enter ${formatUpiAmount(amountPaise)}` : 'Scan with any UPI app'

/** The words sent along with a payment link or QR image. The UPI ID has its own line, so it is easy to copy and pay by hand. */
export const upiMessage = ({ amountPaise, note, eventName, upiId, url }: { amountPaise: number; note: string; eventName: string; upiId: string; url?: string }) =>
  `Pay ${formatUpiAmount(amountPaise)} for ${note.trim() || eventName}${url ? `: ${url}` : ''}\nUPI: ${upiId}`
