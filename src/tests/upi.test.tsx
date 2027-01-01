import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PayScreen } from '@/components/upi/PayScreen'
import { payUrl } from '@/lib/share'
import { isUpiId, parseUpiAmount, upiAmountError, upiMessage, upiPaymentLink, upiPictureHint, upiPictureLink } from '@/lib/upi'
import { upiChoices } from '@/lib/upi-choices'
import { wrapText } from '@/lib/upi-image'
import type { MemberGroup } from '@/types/trip'

const settings = { upi_id: 'maya.trip@okbank', payee_name: 'Maya', amount_paise: 200000, note: 'Goa advance', allow_amount_edit: false, show_qr: true, show_link: true }

describe('UPI links', () => {
  it('builds an exact amount from whole paise without a merchant code', () => {
    expect(upiPaymentLink({ upiId: 'maya.trip@okbank', payeeName: 'Maya', amountPaise: 200000, note: 'Goa advance' }))
      .toBe('upi://pay?pa=maya.trip@okbank&pn=Maya&am=2000.00&cu=INR&tn=Goa%20advance')
    expect(upiPaymentLink({ upiId: 'maya@okbank', payeeName: 'Maya', amountPaise: 12305 })).toBe('upi://pay?pa=maya@okbank&pn=Maya&am=123.05&cu=INR')
    expect(upiPaymentLink({ upiId: 'maya@okbank', payeeName: 'Maya', amountPaise: 100 })).not.toContain('mc=')
  })
  it('leaves the amount out of the QR picture only above ₹2,000, and never out of the payment page', () => {
    const at = (amountPaise: number) => ({ upiId: 'maya@okbank', payeeName: 'Maya', amountPaise })
    expect(upiPictureLink(at(200000))).toBe(upiPaymentLink(at(200000)))
    expect(upiPictureHint(200000)).toBe('Scan with any UPI app')
    expect(upiPictureLink(at(200001))).toBe('upi://pay?pa=maya@okbank&pn=Maya&cu=INR')
    expect(upiPictureHint(255000)).toBe('Scan, then enter ₹2,550')
    expect(upiPaymentLink(at(255000))).toContain('&am=2550.00&')
  })
  it('can leave the amount out everywhere, for people to type it', () => {
    const open = { upiId: 'maya@okbank', payeeName: 'Maya', amountPaise: null, note: 'Goa' }
    expect(upiPaymentLink(open)).toBe('upi://pay?pa=maya@okbank&pn=Maya&cu=INR&tn=Goa')
    expect(upiPictureLink(open)).toBe(upiPaymentLink(open))
    expect(upiPictureHint(null)).toBe('Scan, then enter the amount')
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
  expect(payUrl('0123456789abcdef', 80000)).toBe(`${window.location.origin}/p/0123456789abcdef?amount=800`)
  expect(payUrl('0123456789abcdef', 65050)).toBe(`${window.location.origin}/p/0123456789abcdef?amount=650.50`)
  expect(payUrl('0123456789abcdef', null)).toBe(`${window.location.origin}/p/0123456789abcdef?amount=any`)
})

describe('the amounts with a QR code of their own', () => {
  const group = (id: string, name: string, amount_paise: number | null) => ({ id, name, amount_paise, member_ids: [], created_at: `2026-12-0${id}T10:00:00Z` }) as unknown as MemberGroup
  const NONE = ['No amount', null, 'Goa advance']
  const list = (groups: MemberGroup[], per_head_paise: number | null = null, amount_paise = 200000, note = 'Goa advance') =>
    upiChoices({ trip_member_groups: groups, per_head_paise }, { amount_paise, note }).map(({ label, amountPaise, note }) => [label, amountPaise, note])

  it('has one for the usual amount and one for each group with an amount', () => {
    expect(list([group('2', 'Without alcohol', 80000), group('1', 'With alcohol', 120000), group('3', 'Drivers', null)])).toEqual([
      ['₹2,000', 200000, 'Goa advance'], ['With alcohol', 120000, 'Goa advance - With alcohol'], ['Without alcohol', 80000, 'Goa advance - Without alcohol'], NONE,
    ])
  })
  it('leaves the usual amount out when a group already has it', () => {
    expect(list([group('1', 'With alcohol', 200000)], 80000)).toEqual([['With alcohol', 200000, 'Goa advance - With alcohol'], ['Everyone else', 80000, 'Goa advance'], NONE])
    expect(list([], 200000)).toEqual([['Everyone', 200000, 'Goa advance'], NONE])
    expect(list([])).toEqual([['₹2,000', 200000, 'Goa advance'], NONE])
  })
  it('skips amounts UPI does not allow, and keeps a note within its limit', () => {
    expect(list([group('1', 'Hall', 10_000_100), group('2', 'Tiny', 50)])).toEqual([['₹2,000', 200000, 'Goa advance'], NONE])
    expect(list([group('1', 'With alcohol', 120000)], null, 200000, 'x'.repeat(80))[1]![2]).toBe(`${'x'.repeat(65)} - With alcohol`)
    expect(list([group('1', 'With alcohol', 120000)], null, 200000, ' ')[1]![2]).toBe('With alcohol')
  })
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
    expect(upiMessage({ amountPaise: 200000, note: ' Goa advance ', eventName: 'Goa', upiId: 'maya@okbank', url: 'https://x.test/p/abc' })).toBe('Pay ₹2,000 for Goa advance: https://x.test/p/abc\nUPI: maya@okbank')
    expect(upiMessage({ amountPaise: 200050, note: '  ', eventName: 'Goa', upiId: 'maya@okbank' })).toBe('Pay ₹2,000.50 for Goa\nUPI: maya@okbank')
    expect(upiMessage({ amountPaise: null, note: '', eventName: 'Goa', upiId: 'maya@okbank' })).toBe('Pay for Goa\nUPI: maya@okbank')
  })
})

describe('payment page', () => {
  it('keeps the amount fixed unless editing is allowed', () => {
    render(<PayScreen eventName="Goa" settings={settings} />)
    expect(screen.getByRole('heading').textContent).toBe('Pay Maya ₹2,000')
    expect(screen.queryByRole('button', { name: 'Edit amount' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Pay ₹2,000' }).getAttribute('href')).toContain('am=2000.00')
  })
  it('changes the link and QR code after an allowed edit, and can go back', () => {
    render(<PayScreen eventName="Goa" settings={{ ...settings, allow_amount_edit: true }} />)
    const change = (value: string) => { fireEvent.change(screen.getByLabelText('Amount in rupees'), { target: { value } }); fireEvent.click(screen.getByRole('button', { name: 'Update' })) }
    fireEvent.click(screen.getByRole('button', { name: 'Edit amount' }))
    expect(screen.queryByRole('button', { name: 'Back to ₹2,000' })).toBeNull()
    change('0')
    expect(screen.getByRole('alert').textContent).toContain('at least ₹1')
    change('1500.50')
    expect(screen.getByRole('link', { name: 'Pay ₹1,500.50' }).getAttribute('href')).toContain('am=1500.50')
    expect(screen.getByTitle(/QR code to pay ₹1,500\.50/)).toBeTruthy()
    expect(screen.getByText('Maya asked for ₹2,000')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Edit amount' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to ₹2,000' }))
    expect(screen.getByRole('link', { name: 'Pay ₹2,000' })).toBeTruthy()
    expect(screen.queryByText(/asked for/)).toBeNull()
  })
  it('asks for no amount when the link has none', () => {
    render(<PayScreen eventName="Goa" settings={{ ...settings, amount_paise: null, allow_amount_edit: true }} />)
    expect(screen.getByRole('heading').textContent).toBe('Pay Maya ')
    expect(screen.getByText('Enter the amount in your UPI app.')).toBeTruthy()
    expect(screen.getByTitle('UPI QR code to pay any amount to Maya')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Pay with UPI app' }).getAttribute('href')).toBe('upi://pay?pa=maya.trip@okbank&pn=Maya&cu=INR&tn=Goa%20advance')
    expect(screen.queryByRole('button', { name: 'Edit amount' })).toBeNull()
  })
  it('hides the QR code and pay button when they are off, but always offers the UPI ID', () => {
    render(<PayScreen eventName="Goa" settings={{ ...settings, show_qr: false, show_link: false }} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByTitle(/QR code/)).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Copy UPI ID' }).length).toBeGreaterThan(0)
  })
})
