import { describe, expect, it } from 'vitest'
import { pastPeople, sameName } from '../lib/people'
import type { TripMember } from '../types/trip'

const event = (...people: (string | [string, string])[]) => ({ trip_members: people.map(person => ({ name: Array.isArray(person) ? person[0] : person, status: Array.isArray(person) ? person[1] : 'ACTIVE' }) as TripMember) })

describe('people from other events', () => {
  it('lists each person once, newest event first', () => {
    expect(pastPeople([event('Zoya', 'Kabir'), event('KABIR', ' Nila  Rao'), event('nila rao', 'Dev')])).toEqual(['Zoya', 'Kabir', 'Nila  Rao', 'Dev'])
  })
  it('leaves out people already here, removed people and events that are not loaded', () => {
    expect(pastPeople([undefined, null, event('Maya', ['Sam', 'INACTIVE'], '  '), event('Dev')], ['maya '])).toEqual(['Dev'])
  })
  it('still offers someone who is only inactive in one event', () => {
    expect(pastPeople([event(['Sam', 'INACTIVE']), event('Sam')])).toEqual(['Sam'])
  })
  it('does not offer the sponsor of another event', () => {
    const sponsored = event('ABC Traders', 'Dev')
    sponsored.trip_members[0]!.sponsor_label = 'Sponsor'
    expect(pastPeople([sponsored])).toEqual(['Dev'])
  })
  it('compares names without case or extra spaces', () => expect(sameName('  Asha   RAO ')).toBe('asha rao'))
})
