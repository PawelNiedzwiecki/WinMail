import type { SnoozedInfo } from './types'

/** How a snoozed row says when it comes back: "Back 18:00", "Back Mon 08:00", "Back 14 Dec 08:00". */
export function wakeLabel(until: string, now = new Date()): string {
  const d = new Date(until)
  // Due: it moves at the next check.
  if (d.getTime() <= now.getTime()) return 'Back soon'
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return `Back ${time}`
  // A weekday name is only unambiguous up to six days ahead.
  const week = new Date(now)
  week.setDate(now.getDate() + 7)
  week.setHours(0, 0, 0, 0)
  const day =
    d < week
      ? d.toLocaleDateString('en-GB', { weekday: 'short' })
      : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return `Back ${day} ${time}`
}

/**
 * The wake time of each message, keyed by `accountId|messageId`. A later record wins over an earlier
 * one for the same message.
 */
export const wakeTimes = (list: SnoozedInfo[]): Map<string, string> =>
  new Map(list.map((s) => [`${s.accountId}|${s.messageId}`, s.until]))
