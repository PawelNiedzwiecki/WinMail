import { describe, expect, it } from 'vitest'
import { cardTitle, switchedRecipients, toChip } from './addresses'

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
