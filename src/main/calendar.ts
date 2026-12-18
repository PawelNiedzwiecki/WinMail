import ICAL from 'ical.js'
import type { Address, CalendarInvite, InviteAnswer, InviteAttendee } from '../shared/types'

/**
 * Calendar invitations in mail (iCalendar, RFC 5545; sent and answered as in RFC 5546 / iMIP).
 * Outlook, Google Calendar and iCloud send a text/calendar part, often with a copy as invite.ics.
 */

type Part = { contentType: string; filename?: string; content: Buffer }

const isCalendar = (a: Part) =>
  /^(text\/calendar|application\/ics)$/i.test(a.contentType) || /\.ics$/i.test(a.filename ?? '')

/** The inline text/calendar alternative: shown as the event card, not as an unnamed attachment. */
export const isInlineCalendar = (a: { contentType: string; filename?: string }) =>
  /^text\/calendar$/i.test(a.contentType) && !a.filename

/** The inline text/calendar part, else an attached .ics. */
export function findCalendarPart(parts: Part[]): string | null {
  const inline = parts.findIndex(isInlineCalendar)
  const index = inline >= 0 ? inline : parts.findIndex(isCalendar)
  return index < 0 ? null : parts[index]!.content.toString('utf8')
}

const ANSWERS: InviteAnswer[] = ['ACCEPTED', 'TENTATIVE', 'DECLINED']

const mailto = (v: unknown) => (typeof v === 'string' ? v.replace(/^mailto:/i, '').trim() : '')

/** Time zone definitions may have this many parts, and this many that repeat; real ones have far fewer. */
const MAX_ZONE_PARTS = 500
const MAX_ZONE_RULES = 20
/** Events outside these years, or longer than this, are not real invitations. */
const MIN_YEAR = 1900
const MAX_YEAR = 2200
const MAX_DURATION_S = 10 * 366 * 86_400

/**
 * ical.js works out every clock change a time zone rule describes, and the rule is the sender's text: one that repeats
 * every second runs WinMail out of memory. Real zones change on a day or two of one month a year, so only that passes.
 */
function zoneRuleIsSafe(rule: unknown): boolean {
  if (!(rule instanceof ICAL.Recur) || rule.freq !== 'YEARLY') return false
  const parts = rule.parts as Record<string, (string | number)[] | undefined>
  if (Object.keys(parts).some((k) => !['BYMONTH', 'BYMONTHDAY', 'BYDAY'].includes(k))) return false
  const days = parts.BYMONTHDAY ?? []
  return (
    (parts.BYMONTH ?? []).length <= 1 &&
    (parts.BYDAY ?? []).length <= 1 &&
    days.length <= 7 &&
    // A day no month has (30 February) is searched for year after year.
    (!days.length || days.some((d) => Math.abs(Number(d)) <= 28))
  )
}

function zonesAreSafe(zones: ICAL.Component[]): boolean {
  const parts = zones.flatMap((z) => z.getAllSubcomponents())
  const rules = parts.flatMap((p) => p.getAllProperties('rrule'))
  return parts.length <= MAX_ZONE_PARTS && rules.length <= MAX_ZONE_RULES && rules.every((r) => zoneRuleIsSafe(r.getFirstValue()))
}

/** Whether the event's dates can be worked out quickly: ical.js counts a long duration month by month. */
function datesAreSafe(event: ICAL.Component): boolean {
  const duration = event.getFirstPropertyValue('duration')
  if (duration instanceof ICAL.Duration && !(Math.abs(duration.toSeconds()) <= MAX_DURATION_S)) return false
  return ['dtstart', 'dtend'].every((name) => {
    const t = event.getFirstPropertyValue(name)
    return !(t instanceof ICAL.Time) || (t.year >= MIN_YEAR && t.year <= MAX_YEAR)
  })
}

function parse(text: string): { cal: ICAL.Component; ev: ICAL.Event } | null {
  try {
    const cal = new ICAL.Component(ICAL.parse(text))
    const zones = cal.getAllSubcomponents('vtimezone')
    if (!zonesAreSafe(zones)) return null
    // Zones are kept app-wide by name: start afresh, or one sender's "Europe/London" would move the next one's events.
    ICAL.TimezoneService.reset()
    // Outlook names zones its own way ("GMT Standard Time") and defines them in the file.
    for (const tz of zones) ICAL.TimezoneService.register(tz)
    // Several VEVENTs mean a series plus changed occurrences; the one without RECURRENCE-ID is the series.
    const events = cal.getAllSubcomponents('vevent')
    const main = events.find((e) => !e.hasProperty('recurrence-id')) ?? events[0]
    return main && datesAreSafe(main) ? { cal, ev: new ICAL.Event(main) } : null
  } catch {
    return null
  }
}

/** All-day events keep their calendar dates ("2026-10-27"); timed ones become instants. */
function when(t: ICAL.Time | null): string | null {
  if (!t) return null
  if (t.isDate) return `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`
  return t.toJSDate().toISOString()
}

const CONFERENCE_HOST = /(^|\.)(meet\.google\.com|teams\.microsoft\.com|zoom\.us|[\w-]+\.zoom\.us)$/i

function safeConferenceUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const raw = value.trim().replace(/\\n/gi, '').replace(/[<>]/g, '')
  try {
    const url = new URL(raw)
    return /^https?:$/.test(url.protocol) && CONFERENCE_HOST.test(url.hostname) ? url.href : null
  } catch {
    return null
  }
}

function conferenceUrl(ev: ICAL.Event): string | null {
  const component = ev.component
  const conference = safeConferenceUrl(component.getFirstPropertyValue('x-google-conference'))
  if (conference) return conference
  const url = safeConferenceUrl(component.getFirstPropertyValue('url'))
  if (url) return url
  const description = String(component.getFirstPropertyValue('description') ?? '')
  const links = description.match(/https?:\/\/[^\s<>"']+/gi) ?? []
  for (const link of links) {
    const result = safeConferenceUrl(link.replace(/[),.;!?]+$/, ''))
    if (result) return result
  }
  return null
}

/** What the reading pane shows; null when the part isn't a usable event. `me` are your addresses, lower case. */
export function parseInvite(text: string, me: string[]): CalendarInvite | null {
  const p = parse(text)
  if (!p) return null
  const { cal, ev } = p
  if (!ev.startDate) return null
  const method = String(cal.getFirstPropertyValue('method') ?? 'PUBLISH').toUpperCase()
  const attendees: InviteAttendee[] = ev.attendees
    .map((a) => ({
      name: String(a.getParameter('cn') ?? ''),
      email: mailto(a.getFirstValue()),
      status: String(a.getParameter('partstat') ?? 'NEEDS-ACTION').toUpperCase()
    }))
    .filter((a) => a.email)
  const orgProp = ev.component.getFirstProperty('organizer')
  const organizer: Address | null = orgProp
    ? { name: String(orgProp.getParameter('cn') ?? ''), email: mailto(orgProp.getFirstValue()) }
    : null
  const mine = attendees.find((a) => me.includes(a.email.toLowerCase()))
  const answer = mine && (ANSWERS as string[]).includes(mine.status) ? (mine.status as InviteAnswer) : null
  const end = ev.endDate ?? null
  return {
    method,
    uid: ev.uid || '',
    summary: ev.summary || '(No title)',
    start: when(ev.startDate)!,
    end: when(end),
    allDay: ev.startDate.isDate,
    recurring: ev.isRecurring(),
    location: ev.location || null,
    conferenceUrl: conferenceUrl(ev),
    organizer: organizer?.email ? organizer : null,
    attendees,
    answer,
    isOrganizer: !!organizer && me.includes(organizer.email.toLowerCase())
  }
}

/** Properties a reply keeps from the invitation: enough for any calendar to match it to the event. */
const KEEP = ['uid', 'sequence', 'recurrence-id', 'dtstart', 'dtend', 'duration', 'summary', 'location', 'organizer']

/**
 * An iMIP REPLY (RFC 5546 3.2.3) to an invitation: the event with you as its only attendee and your answer.
 * Time zone definitions come along so DTSTART still means the same time.
 */
export function buildReply(text: string, me: Address, answer: InviteAnswer): { ics: string; summary: string; organizer: string } {
  const p = parse(text)
  if (!p) throw new Error("This invitation can't be read.")
  const { cal, ev } = p
  const organizer = mailto(ev.component.getFirstPropertyValue('organizer'))
  if (!organizer) throw new Error("This invitation doesn't say who sent it, so there's no one to answer.")

  const reply = new ICAL.Component('vcalendar')
  reply.addPropertyWithValue('prodid', '-//WinMail//Calendar reply//EN')
  reply.addPropertyWithValue('version', '2.0')
  reply.addPropertyWithValue('method', 'REPLY')
  for (const tz of cal.getAllSubcomponents('vtimezone')) reply.addSubcomponent(new ICAL.Component(tz.toJSON()))

  const out = new ICAL.Component('vevent')
  for (const name of KEEP) for (const prop of ev.component.getAllProperties(name)) out.addProperty(new ICAL.Property(prop.toJSON()))
  // DTSTAMP must be UTC (RFC 5545 3.8.7.2); Time.now() would be floating local time.
  out.addPropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true))
  // Answer with the address the invitation used for you, so the organiser's calendar finds the guest.
  const invited = ev.attendees.find((a) => mailto(a.getFirstValue()).toLowerCase() === me.email.toLowerCase())
  const attendee = new ICAL.Property('attendee')
  attendee.setValue(`mailto:${invited ? mailto(invited.getFirstValue()) : me.email}`)
  if (me.name) attendee.setParameter('cn', me.name)
  attendee.setParameter('partstat', answer)
  out.addProperty(attendee)
  reply.addSubcomponent(out)

  return { ics: reply.toString(), summary: ev.summary || '(No title)', organizer }
}
