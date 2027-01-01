import { amountText } from './money'
import { NO_AMOUNT, type UpiAmount } from './upi'
import type { Trip } from '@/types/trip'

/** The readable part of a shared address. Only the token opens it. */
export const linkName = (name: string) => name.toLowerCase().replace(/\s+/g, '-')

export function shareUrl({ name, share_token }: Pick<Trip, 'name' | 'share_token'>) {
  return `${window.location.origin}/shared/${encodeURIComponent(linkName(name))}/${share_token}`
}

const SHOWN = { share_show_people: 'what each person paid and owes', share_show_per_head: 'the amount per head', share_show_split: 'how each expense is split' }

/** What visitors of the shared link see, in words. */
export function sharedText(trip: Pick<Trip, keyof typeof SHOWN>) {
  const parts = ['the expenses', ...(Object.keys(SHOWN) as (keyof typeof SHOWN)[]).filter(key => trip[key]).map(key => SHOWN[key])]
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : 'the expenses and their total'
}

/** A short address for the payment page. The start of the token is enough: `open_pay_link` in the database finds the rest. When it is left out, the page asks for the amount in the UPI settings. */
export const payUrl = (shareToken: string, amountPaise?: UpiAmount) =>
  `${window.location.origin}/p/${shareToken.replaceAll('-', '').slice(0, 16)}${amountPaise === undefined ? '' : `?amount=${amountPaise === null ? NO_AMOUNT : amountText(amountPaise)}`}`

/** Returns false when the browser refused, after showing the text so it can be copied by hand. */
export async function copyText(text: string, label: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    window.prompt(label, text)
    return false
  }
}

export async function shareText(data: ShareData) {
  try { await navigator.share(data) } catch { /* Closing the share sheet needs no message. */ }
}
