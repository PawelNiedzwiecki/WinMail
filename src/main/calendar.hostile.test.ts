import { describe, expect, it } from 'vitest'
import { buildReply, parseInvite } from './calendar'

/** A zone five hours ahead of UTC whose clock-change rule is `rule`. */
const zone = (tzid: string, rule = '', start = '19700101T000000') =>
  ['BEGIN:VTIMEZONE', `TZID:${tzid}`, 'BEGIN:STANDARD', `DTSTART:${start}`, 'TZOFFSETFROM:+0500', 'TZOFFSETTO:+0500',
    ...(rule ? [`RRULE:${rule}`] : []), 'END:STANDARD', 'END:VTIMEZONE'].join('\r\n')

const invite = (zones: string[], ...event: string[]) =>
  ['BEGIN:VCALENDAR', 'METHOD:REQUEST', ...zones, 'BEGIN:VEVENT', 'UID:1', 'SUMMARY:Meeting', 'ORGANIZER:mailto:a@x.example',
    ...event, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')

const AT = 'DTSTART;TZID=Zone:20261220T100000'

describe('invitations written to hang or crash WinMail', () => {
  it.each([
    'FREQ=SECONDLY', 'FREQ=MINUTELY', 'FREQ=HOURLY', 'FREQ=DAILY',
    'FREQ=YEARLY;BYHOUR=1,2,3;BYMINUTE=1,2,3', 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30;BYDAY=MO'
  ])('refuses a time zone that changes by %s', (rule) => {
    expect(parseInvite(invite([zone('Zone', rule)], AT), [])).toBeNull()
    expect(() => buildReply(invite([zone('Zone', rule)], AT), { name: '', email: 'me@x.example' }, 'ACCEPTED')).toThrow("can't be read")
  })

  it('refuses far-off dates, endless durations and piles of zones', () => {
    expect(parseInvite(invite([zone('Zone')], 'DTSTART;TZID=Zone:99991220T100000'), [])).toBeNull()
    expect(parseInvite(invite([], 'DTSTART:20261220T100000Z', 'DURATION:P999999999999W'), [])).toBeNull()
    expect(parseInvite(invite(Array(21).fill(zone('Zone', 'FREQ=YEARLY')), AT), [])).toBeNull()
  })

  it('reads the slowest zones it still accepts quickly', () => {
    const started = performance.now()
    for (const rule of ['FREQ=YEARLY;BYMONTH=2;BYDAY=5SU', 'FREQ=YEARLY;BYMONTH=2;BYDAY=6SU', 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29,30,31;BYDAY=SU']) {
      parseInvite(invite(Array.from({ length: 20 }, () => zone('Zone', rule, '16010101T000000')), 'DTSTART;TZID=Zone:22001220T100000'), [])
      const parts = zone('Zone', rule, '16010101T000000').split('\r\n').slice(2, -1)
      const one = ['BEGIN:VTIMEZONE', 'TZID:Zone', ...Array(20).fill(parts).flat(), 'END:VTIMEZONE'].join('\r\n')
      parseInvite(invite([one], 'DTSTART;TZID=Zone:22001220T100000'), [])
    }
    expect(performance.now() - started).toBeLessThan(5000)
  })
})

describe('time zones of real invitations', () => {
  const part = (kind: string, start: string, from: string, to: string, rule: string) =>
    [`BEGIN:${kind}`, `DTSTART:${start}`, `TZOFFSETFROM:${from}`, `TZOFFSETTO:${to}`, `RRULE:${rule}`, `END:${kind}`]
  const warsaw = (start: string, winter: string, summer: string) =>
    ['BEGIN:VTIMEZONE', 'TZID:Zone', ...part('STANDARD', `${start}T030000`, '+0200', '+0100', winter),
      ...part('DAYLIGHT', `${start}T020000`, '+0100', '+0200', summer), 'END:VTIMEZONE'].join('\r\n')

  it.each([
    ['Google', warsaw('19700329', 'FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU')],
    ['Outlook', warsaw('16010101', 'FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10', 'FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3')],
    ['by dates', warsaw('19700329', 'FREQ=YEARLY;BYMONTH=10;BYMONTHDAY=25,26,27,28,29,30,31;BYDAY=SU',
      'FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=25,26,27,28,29,30,31;BYDAY=SU')]
  ])('%s: winter and summer time are right', (_name, tz) => {
    expect(parseInvite(invite([tz], AT), [])?.start).toBe('2026-12-20T09:00:00.000Z')
    expect(parseInvite(invite([tz], 'DTSTART;TZID=Zone:20260720T100000'), [])?.start).toBe('2026-07-20T08:00:00.000Z')
  })

  it('one invitation’s zone does not change the next one’s times', () => {
    const plain = invite([], 'DTSTART;TZID=Europe/Warsaw:20261220T100000')
    const before = parseInvite(plain, [])?.start
    expect(parseInvite(invite([zone('Europe/Warsaw')], 'DTSTART;TZID=Europe/Warsaw:20261220T100000'), [])?.start).toBe('2026-12-20T05:00:00.000Z')
    expect(parseInvite(plain, [])?.start).toBe(before)
  })
})
