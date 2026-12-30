import { amountText } from './money'
import type { Trip } from '@/types/trip'

/** The readable part of a shared address. Only the token opens it. */
export const linkName = (name: string) => name.toLowerCase().replace(/\s+/g, '-')

export function shareUrl({ name, share_token }: Pick<Trip, 'name' | 'share_token'>) {
  return `${window.location.origin}/shared/${encodeURIComponent(linkName(name))}/${share_token}`
}

/** A short address for the payment page. The start of the token is enough: `open_pay_link` in the database finds the rest. Without an amount the page asks for the one in the UPI settings. */
export const payUrl = (shareToken: string, amountPaise?: number) =>
  `${window.location.origin}/p/${shareToken.replaceAll('-', '').slice(0, 16)}${amountPaise ? `?amount=${amountText(amountPaise)}` : ''}`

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
