import { describe, expect, it } from 'vitest'
import { parseInvite } from './calendar'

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
