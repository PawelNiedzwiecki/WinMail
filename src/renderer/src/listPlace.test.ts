import { describe, expect, it } from 'vitest'
import type { MessageSummary } from '@shared/types'
import { restorableSelection } from './listPlace'

const msg = (uid: number, seen: boolean, extra: Partial<MessageSummary> = {}): MessageSummary =>
  ({
    key: `a|INBOX|${uid}`,
    accountId: 'a',
    mailbox: 'INBOX',
    uid,
    from: { name: '', email: 'x@example.com' },
    to: [],
    subject: 's',
    preview: '',
    date: new Date(2026, 0, uid).toISOString(),
    seen,
    flagged: false,
    hasAttachments: false,
    ...extra
  }) as MessageSummary

const shown = { markRead: 'shown' as const, conversations: false }

describe('restorableSelection', () => {
  it('brings back a read message', () => {
    expect(restorableSelection('a|INBOX|1', [msg(1, true)], shown)).toBe('a|INBOX|1')
  })
  it('selects nothing when there was no selection or the message is gone', () => {
    expect(restorableSelection(null, [msg(1, true)], shown)).toBeNull()
    expect(restorableSelection('a|INBOX|2', [msg(1, true)], shown)).toBeNull()
  })
  it('does not select an unread message that showing would mark read', () => {
    expect(restorableSelection('a|INBOX|1', [msg(1, false)], shown)).toBeNull()
    expect(restorableSelection('a|INBOX|1', [msg(1, false)], { ...shown, markRead: 'delay' })).toBeNull()
  })
  it('selects an unread message when marking is only by hand', () => {
    expect(restorableSelection('a|INBOX|1', [msg(1, false)], { ...shown, markRead: 'manual' })).toBe('a|INBOX|1')
  })
  it('looks at the whole conversation when grouped', () => {
    const list = [msg(2, false, { threadId: 't' }), msg(1, true, { threadId: 't' })]
    expect(restorableSelection('a|INBOX|1', list, { ...shown, conversations: true })).toBeNull()
    expect(restorableSelection('a|INBOX|1', list, shown)).toBe('a|INBOX|1')
  })
})
