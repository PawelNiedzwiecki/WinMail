import { describe, expect, it } from 'vitest'
import { switchedRecipients, toChip } from './addresses'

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
