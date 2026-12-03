import { describe, expect, it } from 'vitest'
import type { Account } from '@shared/types'
import { toChip } from './addresses'
import { answeredThrough, attachmentSize, blockingProblem, confirmations, extensionOf, isBlocked } from './checks'
import type { ComposeSession } from './sessions'

const session = (over: Partial<ComposeSession> = {}): ComposeSession =>
  ({ subject: '', attachments: [], to: [], cc: [], bcc: [], ...over }) as unknown as ComposeSession

describe('confirmations', () => {
  it('asks about an empty message and a forgotten attachment before sending', () => {
    expect(confirmations(session(), '').map((c) => c.kind)).toEqual(['send-empty'])
    const [c] = confirmations(session({ subject: 'Report' }), 'The report is attached.')
    expect(c).toMatchObject({ kind: 'send-no-attachment', ok: 'Send Anyway' })
    expect(c!.scheduleAt).toBeUndefined()
  })

  it('asks nothing when the attachment is there', () => {
    const attached = session({ subject: 'Report', attachments: [{ filename: 'r.pdf', size: 1 }] as ComposeSession['attachments'] })
    expect(confirmations(attached, 'The report is attached.')).toEqual([])
  })

  it('keeps the chosen time when Schedule send asks, so OK goes on scheduling', () => {
    const at = new Date('2026-12-02T08:00:00.000Z')
    const asks = confirmations(session(), 'See attached.', at)
    expect(asks.map((c) => c.kind)).toEqual(['send-no-subject', 'send-no-attachment'])
    expect(asks[0]!.text).toBe('Schedule this message without a subject?')
    expect(asks[1]).toMatchObject({ ok: 'Schedule Anyway', scheduleAt: '2026-12-02T08:00:00.000Z' })
    const empty = confirmations(session(), '', at)[0]!
    expect(empty).toMatchObject({ kind: 'send-empty', ok: 'Schedule Anyway', scheduleAt: at.toISOString() })
    expect(empty.text).toMatch(/^Schedule this message/)
  })

  it('asks about a missing subject when there is text', () => {
    const [c] = confirmations(session(), 'Hi Anna')
    expect(c).toMatchObject({ kind: 'send-no-subject', text: 'Send this message without a subject?', ok: 'Send Anyway' })
    expect(confirmations(session({ subject: 'Re: Lunch' }), 'Hi Anna')).toEqual([])
  })

  it('treats the questions before an answered one as answered', () => {
    expect(answeredThrough('send-no-attachment')).toEqual(['send-empty', 'send-no-subject', 'send-no-attachment'])
    expect(answeredThrough('send-no-subject')).toEqual(['send-empty', 'send-no-subject'])
  })
})

describe('attachmentSize', () => {
  const gmail = { provider: 'gmail' } as Account
  const MB = 1024 * 1024
  it('shows the total against the limit, and the problem once over it', () => {
    expect(attachmentSize([], gmail)).toBeNull()
    expect(attachmentSize([{ size: 18.4 * MB }, { size: 5, pending: true }], gmail)).toEqual({ over: false, text: '18.4 of 25 MB' })
    const over = attachmentSize([{ size: 20 * MB }, { size: 10 * MB }], gmail)!
    expect(over.over).toBe(true)
    expect(over.text).toMatch(/^Too large to send: 30\.0 MB of attachments, .* allows 25 MB\.$/)
  })
})

describe('blocked files', () => {
  const gmail = { provider: 'gmail' } as Account
  const icloud = { provider: 'icloud' } as Account

  it('reads the extension in lower case, and none from a dotfile', () => {
    expect(['Setup.EXE', 'a.tar.gz', '.env', 'README'].map(extensionOf)).toEqual(['exe', 'gz', '', ''])
  })

  it('blocks only what the provider refuses', () => {
    expect(isBlocked('Setup.EXE', gmail)).toBe(true)
    expect(isBlocked('Setup.exe', icloud)).toBe(false)
    expect(isBlocked('Setup.exe', undefined)).toBe(false)
  })
})

describe('blockingProblem', () => {
  const gmail = { provider: 'gmail' } as Account
  const to = [toChip({ name: '', email: 'anna@x.com' })]
  const file = (filename: string, size: number) => [{ filename, size }] as ComposeSession['attachments']

  it('needs a recipient in any field', () => {
    expect(blockingProblem(session(), gmail)).toBe('Add at least one recipient.')
    expect(blockingProblem(session({ bcc: to }), gmail)).toBeNull()
  })

  it('names the bad address and its field', () => {
    const cc = [toChip({ name: '', email: 'bob' })]
    expect(blockingProblem(session({ to, cc }), gmail)).toBe('Check the address “bob” in Cc.')
  })

  it('refuses blocked and oversized attachments', () => {
    expect(blockingProblem(session({ to, attachments: file('run.exe', 1) }), gmail)).toMatch(/doesn't allow sending run\.exe/)
    expect(blockingProblem(session({ to, attachments: file('big.zip', 26 * 1024 * 1024) }), gmail)).toMatch(/^Too large to send/)
    expect(blockingProblem(session({ to, attachments: file('r.pdf', 1) }), gmail)).toBeNull()
  })
})
