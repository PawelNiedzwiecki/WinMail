import { describe, expect, it } from 'vitest'
import type { Account, MailboxInfo } from '@shared/types'
import { parseChoice, parseCollapsed, parseSelection, selectionExists } from './uiState'

const acc = (id: string, enabled = true) => ({ id, enabled }) as Account
const box = (path: string) => ({ path }) as MailboxInfo

describe('parseSelection', () => {
  it('reads each kind of selection', () => {
    expect(parseSelection({ kind: 'all-inboxes' })).toEqual({ kind: 'all-inboxes' })
    expect(parseSelection({ kind: 'magazine', extra: 1 })).toEqual({ kind: 'magazine' })
    expect(parseSelection({ kind: 'mailbox', accountId: 'a', path: 'Sent' })).toEqual({ kind: 'mailbox', accountId: 'a', path: 'Sent' })
    expect(parseSelection({ kind: 'label', accountId: 'a', id: 'Work' })).toEqual({ kind: 'label', accountId: 'a', id: 'Work' })
  })
  it('refuses anything else', () => {
    expect(parseSelection(null)).toBeNull()
    expect(parseSelection('all-inboxes')).toBeNull()
    expect(parseSelection({ kind: 'mailbox', accountId: 'a' })).toBeNull()
    expect(parseSelection({ kind: 'label', id: 'x' })).toBeNull()
    expect(parseSelection({ kind: 'other', accountId: 'a', path: 'x' })).toBeNull()
  })
})

describe('parseCollapsed and parseChoice', () => {
  it('keeps only true or false sections', () => {
    expect(parseCollapsed({ fav: true, a: false, b: 'x' })).toEqual({ fav: true, a: false })
    expect(parseCollapsed([true])).toBeNull()
  })
  it('accepts only listed values', () => {
    const tab = parseChoice(['general', 'accounts'] as const)
    expect(tab('accounts')).toBe('accounts')
    expect(tab('gone')).toBeNull()
  })
})

describe('selectionExists', () => {
  const sent = { kind: 'mailbox', accountId: 'a', path: 'Sent' } as const
  it('always finds the unified views', () => {
    expect(selectionExists({ kind: 'all-inboxes' }, [], {})).toBe(true)
  })
  it('needs the account, switched on', () => {
    expect(selectionExists(sent, [], {})).toBe(false)
    expect(selectionExists(sent, [acc('a', false)], {})).toBe(false)
  })
  it('needs the folder when the folders are known', () => {
    expect(selectionExists(sent, [acc('a')], { a: [box('INBOX'), box('Sent')] })).toBe(true)
    expect(selectionExists(sent, [acc('a')], { a: [box('INBOX')] })).toBe(false)
    expect(selectionExists(sent, [acc('a')], {})).toBe(true)
  })
  it('needs the label when the labels are known', () => {
    const label = { kind: 'label', accountId: 'a', id: 'Work' } as const
    expect(selectionExists(label, [acc('a')], {}, { a: { support: 'keywords', labels: [] } as never })).toBe(false)
    expect(selectionExists(label, [acc('a')], {})).toBe(true)
  })
})
