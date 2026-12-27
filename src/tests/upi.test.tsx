import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { UpiPayCard } from '@/components/upi/UpiPayCard'
import { payUrl } from '@/lib/share'
import { isUpiId, parseUpiAmount, upiAmountError, upiMessage, upiPaymentLink } from '@/lib/upi'
import { wrapText } from '@/lib/upi-image'

const settings = { upi_id: 'maya.trip@okbank', payee_name: 'Maya', amount_paise: 200000, note: 'Goa advance', allow_amount_edit: false, show_qr: true, show_link: true }

describe('UPI links', () => {
  it('builds an exact amount from whole paise', () => {
    expect(upiPaymentLink({ upiId: 'maya.trip@okbank', payeeName: 'Maya', amountPaise: 200000, note: 'Goa advance' }))
      .toBe('upi://pay?pa=maya.trip@okbank&pn=Maya&am=2000.00&cu=INR&tn=Goa%20advance')
    expect(upiPaymentLink({ upiId: 'maya@okbank', payeeName: 'Maya', amountPaise: 12305 })).toBe('upi://pay?pa=maya@okbank&pn=Maya&am=123.05&cu=INR')
  })
  it('does not let a name or note change the payment', () => {
    const link = upiPaymentLink({ upiId: 'maya@okbank', payeeName: 'Maya & Co', amountPaise: 5000, note: 'Trip&am=1.00#50% ₹' })
    const fields = new URLSearchParams(link.split('?')[1])
    expect(fields.getAll('am')).toEqual(['50.00'])
    expect(fields.get('pn')).toBe('Maya & Co')
    expect(fields.get('tn')).toBe('Trip&am=1.00#50% ₹')
  })
  it('rejects bad IDs and amounts', () => {
    for (const id of ['', 'maya', '@bank', 'a@bank', 'maya@', 'maya@bank&am=1', 'maya trip@bank', 'maya@1bank']) expect(isUpiId(id), id).toBe(false)
    expect(isUpiId('98765-43210@ybl')).toBe(true)
    expect(upiAmountError(99)).toBeTruthy()
    expect(upiAmountError(10_000_001)).toBeTruthy()
    expect(upiAmountError(parseUpiAmount('2,000.50'))).toBeUndefined()
    expect(parseUpiAmount('2,000.50')).toBe(200050)
    expect(() => upiPaymentLink({ upiId: 'maya@bank&x=1', payeeName: 'Maya', amountPaise: 5000 })).toThrow()
  })
})

it('makes a short payment address from the start of the share token', () => {
  expect(payUrl('ab12cd34-ef56-4a78-9b01-23456789abcd')).toBe(`${window.location.origin}/p/ab12cd34ef564a78`)
  expect(payUrl('0123456789abcdef'.repeat(4))).toBe(`${window.location.origin}/p/0123456789abcdef`)
})

describe('UPI QR image text', () => {
  const wrap = (text: string, width: number, maxLines: number) => wrapText(text, width, maxLines, value => [...value].length)
  it('breaks between words and never loses part of a UPI ID', () => {
    expect(wrap('Goa long weekend', 9, 3)).toEqual(['Goa long', 'weekend'])
    const id = 'a.very.long.person.name@okhdfcbank'
    const lines = wrap(id, 10, Infinity)
    expect(lines.join('')).toBe(id)
    expect(Math.max(...lines.map(line => line.length))).toBeLessThanOrEqual(10)
  })
  it('ends with … when the text does not fit', () => {
    expect(wrap('one two three four', 7, 2)).toEqual(['one two', 'three…'])
    expect(wrap('abcdefghijkl', 5, 1)).toEqual(['abcd…'])
  })
  it('uses the note, or the event name when there is no note', () => {
    expect(upiMessage(200000, ' Goa advance ', 'Goa')).toBe('Pay ₹2,000 for Goa advance')
    expect(upiMessage(200050, '  ', 'Goa')).toBe('Pay ₹2,000.50 for Goa')
  })
})

describe('UPI pay card', () => {
  it('keeps the amount fixed unless editing is allowed', () => {
    render(<UpiPayCard settings={settings} />)
    expect(screen.getByRole('heading').textContent).toBe('Pay ₹2,000')
    expect(screen.queryByRole('button', { name: 'Edit amount' })).toBeNull()
    expect(screen.getByRole('link', { name: /UPI app/ }).getAttribute('href')).toContain('am=2000.00')
  })
  it('updates the link and QR code after an allowed edit', () => {
    render(<UpiPayCard settings={{ ...settings, allow_amount_edit: true }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit amount' }))
    fireEvent.change(screen.getByLabelText('Amount in rupees'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update' }))
    expect(screen.getByRole('alert').textContent).toContain('at least ₹1')
    fireEvent.change(screen.getByLabelText('Amount in rupees'), { target: { value: '1500.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update' }))
    expect(screen.getByRole('link', { name: /UPI app/ }).getAttribute('href')).toContain('am=1500.50')
    expect(screen.getByTitle(/QR code to pay ₹1,500\.50/)).toBeTruthy()
  })
  it('hides the QR code and button when they are off, but always offers the UPI ID', () => {
    render(<UpiPayCard settings={{ ...settings, show_qr: false, show_link: false }} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByTitle(/QR code/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Copy UPI ID' })).toBeTruthy()
  })
})
