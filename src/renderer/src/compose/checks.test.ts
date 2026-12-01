import { describe, expect, it } from 'vitest'
import { confirmations } from './checks'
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
    expect(asks.map((c) => c.kind)).toEqual(['send-no-attachment'])
    expect(asks[0]).toMatchObject({ ok: 'Schedule Anyway', scheduleAt: '2026-12-02T08:00:00.000Z' })
    const empty = confirmations(session(), '', at)[0]!
    expect(empty).toMatchObject({ kind: 'send-empty', ok: 'Schedule Anyway', scheduleAt: at.toISOString() })
    expect(empty.text).toMatch(/^Schedule this message/)
  })
})
