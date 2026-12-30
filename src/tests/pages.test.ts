import { afterEach, describe, expect, it, vi } from 'vitest'
import { letterOf, letterStops } from '@/lib/letters'
import { pageMove, pageTransition } from '@/lib/page-moves'

const event = '/trips/a'
describe('changing pages', () => {
  it('moves along the tabs in their order', () => {
    expect(pageMove(event, `${event}/expenses`)).toBe('next')
    expect(pageMove(`${event}/settings`, `${event}/members`)).toBe('previous')
    expect(pageMove(`${event}/funds`, '/trips/b/funds')).toBe('fade')
  })
  it('opens one thing on top of its list, and closes it again', () => {
    expect(pageMove('/trips', event)).toBe('open')
    expect(pageMove(`${event}/members`, `${event}/members/m1`)).toBe('open')
    expect(pageMove(`${event}/members/m1`, `${event}/expenses`)).toBe('close')
    expect(pageMove(event, '/trips')).toBe('close')
  })
  it('brings a form up from below, and takes it away again', () => {
    expect(pageMove(event, `${event}/expenses/new`)).toBe('up')
    expect(pageMove(`${event}/expenses/e1/edit`, `${event}/expenses`)).toBe('down')
    expect(pageMove('/trips/new', event)).toBe('down')
  })

  describe('animation', () => {
    const change = { fromLocation: { pathname: event }, toLocation: { pathname: `${event}/members` }, pathChanged: true }
    const motion = (reduced: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
    afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })
    it('is left out when the person wants less movement, for the first page, and while a pop-up is open', () => {
      motion(false)
      expect(pageTransition(change)).toEqual(['next'])
      expect(pageTransition({ ...change, fromLocation: undefined })).toBe(false)
      expect(pageTransition({ ...change, pathChanged: false })).toBe(false)
      document.body.innerHTML = '<div role="dialog"></div>'
      expect(pageTransition(change)).toBe(false)
      document.body.innerHTML = ''
      motion(true)
      expect(pageTransition(change)).toBe(false)
    })
    it('is not repeated after the phone has already moved the page itself', () => {
      motion(false)
      window.dispatchEvent(Object.assign(new Event('popstate'), { hasUAVisualTransition: true }))
      expect(pageTransition(change)).toBe(false)
      expect(pageTransition(change)).toEqual(['next'])
    })
  })
})

describe('letters of a long list', () => {
  it('ignores accents and puts names without a letter together', () => {
    expect(['Élise', ' maya', '3rd floor', '', 'आरव'].map(letterOf)).toEqual(['E', 'M', '#', '#', 'आ'])
  })
  it('knows who comes first for each letter, in the order of the list', () => {
    expect(letterStops([{ name: 'Rohan' }, { name: 'Rahul' }, { name: 'Neha' }])).toEqual([{ letter: 'R', first: { name: 'Rohan' }, count: 2 }, { letter: 'N', first: { name: 'Neha' }, count: 1 }])
  })
})
