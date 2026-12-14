import { describe, expect, it } from 'vitest'
import { buildReply, parseInvite } from './calendar'

const event = (extra: string) => `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:test\nDTSTART:20270101T120000Z\nSUMMARY:Meeting\n${extra}\nEND:VEVENT\nEND:VCALENDAR`

describe('parseInvite conference links', () => {
  it('prefers the Google conference property', () => {
    expect(parseInvite(event('X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij\nURL:https://zoom.us/j/123'), [])?.conferenceUrl)
      .toBe('https://meet.google.com/abc-defg-hij')
  })

  it('uses the event URL when it is a conference link', () => {
    expect(parseInvite(event('URL:https://teams.microsoft.com/l/meetup-join/abc'), [])?.conferenceUrl)
      .toBe('https://teams.microsoft.com/l/meetup-join/abc')
  })

  it('finds the first supported conference link in the description', () => {
    expect(parseInvite(event('DESCRIPTION:Agenda https://example.com\\nJoin https://zoom.us/j/123?pwd=abc.'), [])?.conferenceUrl)
      .toBe('https://zoom.us/j/123?pwd=abc')
  })

  it('ignores unrelated and unsafe URLs', () => {
    expect(parseInvite(event('URL:javascript:alert(1)\nDESCRIPTION:https://example.com'), [])?.conferenceUrl).toBeNull()
  })
})

describe('buildReply organiser', () => {
  const invite = (organizer: string) =>
    ['BEGIN:VCALENDAR', 'VERSION:2.0', 'METHOD:REQUEST', 'BEGIN:VEVENT', 'UID:1', 'DTSTART:20261220T100000Z',
      `ORGANIZER:mailto:${organizer}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
  const me = { name: 'Me', email: 'me@example.com' }

  it('answers a single organiser address', () => {
    expect(buildReply(invite('boss@example.com'), me, 'ACCEPTED').organizer).toBe('boss@example.com')
  })

  it('refuses an organiser that is a list of addresses or not an address', () => {
    for (const bad of ['a@x.example,b@y.example', 'a@x.example;b@y.example', 'Team <a@x.example>', 'nobody']) {
      expect(() => buildReply(invite(bad), me, 'ACCEPTED')).toThrow('organiser address')
    }
  })
})
