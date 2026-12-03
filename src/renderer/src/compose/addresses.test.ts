import { describe, expect, it } from 'vitest'
import {
  cardTitle,
  chipsToString,
  format,
  inQuotes,
  isValidEmail,
  matches,
  parseList,
  switchedRecipients,
  toChip,
  tokenStart
} from './addresses'

const c = (email: string) => toChip({ name: '', email })
const emails = (r: { to: { email: string }[]; cc: { email: string }[] }) => ({
  to: r.to.map((x) => x.email),
  cc: r.cc.map((x) => x.email)
})

const reply = { to: [c('anna@x.com')], cc: [] }
const replyAll = { to: [c('anna@x.com')], cc: [c('bob@x.com'), c('cara@x.com')] }
const forward = { to: [], cc: [] }

describe('switchedRecipients', () => {
  it('keeps a hand-added To when going from Forward to Reply', () => {
    const current = { to: [c('dan@y.com')], cc: [] }
    expect(emails(switchedRecipients(current, forward, reply))).toEqual({ to: ['anna@x.com', 'dan@y.com'], cc: [] })
  })

  it('keeps hand-added chips, drops the old mode’s own ones', () => {
    const current = { to: [c('anna@x.com'), c('dan@y.com')], cc: [c('bob@x.com'), c('cara@x.com'), c('eve@y.com')] }
    expect(emails(switchedRecipients(current, replyAll, reply))).toEqual({ to: ['anna@x.com', 'dan@y.com'], cc: ['eve@y.com'] })
  })

  it('keeps hand-added To chips when switching to Forward', () => {
    const current = { to: [c('anna@x.com'), c('dan@y.com')], cc: [] }
    expect(emails(switchedRecipients(current, reply, forward))).toEqual({ to: ['dan@y.com'], cc: [] })
  })

  it('does not repeat an address the new mode already has, ignoring case', () => {
    const current = { to: [c('anna@x.com'), c('BOB@x.com')], cc: [] }
    // Bob was typed into To by hand in Reply; Reply all puts him in Cc, so he isn't added twice.
    expect(emails(switchedRecipients(current, reply, replyAll))).toEqual({ to: ['anna@x.com'], cc: ['bob@x.com', 'cara@x.com'] })
  })
})

describe('cardTitle', () => {
  const none = { to: [], cc: [], bcc: [] }
  it('uses the subject, then the first recipient, then New Message', () => {
    expect(cardTitle({ ...none, subject: '  Lunch  ', to: [c('anna@x.com')] })).toBe('Lunch')
    expect(cardTitle({ ...none, subject: '', to: [toChip({ name: 'Anna Kowalska', email: 'anna@x.com' })] })).toBe('To Anna Kowalska')
    expect(cardTitle({ ...none, subject: ' ', bcc: [c('bob@x.com')] })).toBe('To bob@x.com')
    expect(cardTitle({ ...none, subject: '' })).toBe('New Message')
  })
  it('counts the other recipients', () => {
    expect(cardTitle({ subject: '', to: [c('anna@x.com'), c('bob@x.com')], cc: [c('cara@x.com')], bcc: [] })).toBe('To anna@x.com +2')
  })
})

describe('typing an address', () => {
  it('starts the token after the last separator outside a quoted name', () => {
    expect(tokenStart('anna@x.com, bo')).toBe(11)
    expect(tokenStart('anna@x.com; bo')).toBe(11)
    expect(tokenStart('"Kowalska, Anna')).toBe(0)
    expect(inQuotes('"Kowalska, ')).toBe(true)
    expect(inQuotes('"Anna \\"A\\" K" <a@x.com>')).toBe(false)
  })

  it('matches the start of the address, domain, name or any word of it', () => {
    const contact = { name: 'Anna Kowalska', email: 'ak@Example.com' }
    for (const q of ['ak@', 'example', 'anna k', 'kowal']) expect(matches(contact, q)).toBe(true)
    expect(matches(contact, 'walska')).toBe(false)
  })
})

describe('parsing and formatting', () => {
  it('accepts addresses with a dotted domain only', () => {
    expect(isValidEmail('a.b+c@x.co.uk')).toBe(true)
    for (const bad of ['a@x', 'a@x..com', 'a b@x.com', '@x.com', 'a']) expect(isValidEmail(bad)).toBe(false)
  })

  it('splits pasted lines into chips and marks what isn’t an address', () => {
    expect(parseList('Anna <anna@x.com>\r\nbob@x.com; nonsense')).toEqual([
      { name: 'Anna', email: 'anna@x.com', valid: true },
      { name: '', email: 'bob@x.com', valid: true },
      { name: '', email: 'nonsense', valid: false }
    ])
    expect(parseList('  ')).toEqual([])
  })

  it('quotes names with punctuation so they parse back the same', () => {
    const chips = [toChip({ name: 'Kowalska, Anna "AK"', email: 'anna@x.com' }), c('bob@x.com')]
    expect(parseList(chipsToString(chips))).toEqual(chips)
    expect(format({ name: 'bob@x.com', email: 'bob@x.com' })).toBe('bob@x.com')
  })
})
