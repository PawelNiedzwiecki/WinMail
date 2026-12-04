import { describe, expect, it } from 'vitest'
import { wakeLabel, wakeTimes } from './snooze'

// Local times, so the labels don't depend on the machine's time zone. 3 December 2026 is a Thursday.
const now = new Date(2026, 11, 3, 12, 0)
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).toISOString()

describe('wakeLabel', () => {
  it('gives only the time later today', () => {
    expect(wakeLabel(at(3, 18), now)).toBe('Back 18:00')
  })

  it('names the weekday within the next six days', () => {
    expect(wakeLabel(at(4, 8), now)).toBe('Back Fri 08:00')
    expect(wakeLabel(at(7, 8), now)).toBe('Back Mon 08:00')
    expect(wakeLabel(at(9, 8), now)).toBe('Back Wed 08:00')
  })

  it('gives the date a week or more ahead', () => {
    expect(wakeLabel(at(10, 8), now)).toBe('Back 10 Dec 08:00')
  })

  it('says soon once the time has passed', () => {
    expect(wakeLabel(at(3, 9), now)).toBe('Back soon')
  })
})

describe('wakeTimes', () => {
  it('keys by account and Message-ID, the later record winning', () => {
    const times = wakeTimes([
      { accountId: 'a', messageId: '<1>', until: at(4, 8) },
      { accountId: 'b', messageId: '<1>', until: at(5, 8) },
      { accountId: 'a', messageId: '<1>', until: at(6, 8) }
    ])
    expect(times.get('a|<1>')).toBe(at(6, 8))
    expect(times.get('b|<1>')).toBe(at(5, 8))
  })
})
