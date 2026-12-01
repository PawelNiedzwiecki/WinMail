import { describe, expect, it } from 'vitest'
import { alreadyThere, deletesForever, offersMoveToInbox } from './moves'

describe('deletesForever', () => {
  it('is true only in the Bin', () => {
    expect(deletesForever('trash')).toBe(true)
    for (const use of ['inbox', 'archive', 'all', 'junk', 'snoozed', null, undefined] as const) {
      expect(deletesForever(use)).toBe(false)
    }
  })
})

describe('alreadyThere', () => {
  it('catches Archive in Archive, Junk in Junk and Inbox in the Inbox', () => {
    expect(alreadyThere('archive', 'archive', true)).toBe(true)
    expect(alreadyThere('junk', 'junk', true)).toBe(true)
    expect(alreadyThere('inbox', 'inbox', true)).toBe(true)
  })

  it('treats All Mail as the archive only when the account has no Archive folder', () => {
    expect(alreadyThere('archive', 'all', false)).toBe(true)
    expect(alreadyThere('archive', 'all', true)).toBe(false)
  })

  it('lets real moves through', () => {
    expect(alreadyThere('archive', 'inbox', true)).toBe(false)
    expect(alreadyThere('inbox', 'junk', true)).toBe(false)
    expect(alreadyThere('junk', 'archive', false)).toBe(false)
    expect(alreadyThere('inbox', null, false)).toBe(false)
    expect(alreadyThere('archive', undefined, false)).toBe(false)
  })

  it('never counts Delete in the Bin, which deletes forever', () => {
    expect(alreadyThere('trash', 'trash', true)).toBe(false)
  })
})

describe('offersMoveToInbox', () => {
  it('leads with Move to Inbox in Archive, All Mail, Snoozed and the Bin', () => {
    for (const use of ['archive', 'all', 'snoozed', 'trash'] as const) expect(offersMoveToInbox(use)).toBe(true)
    for (const use of ['inbox', 'junk', 'sent', 'drafts', null, undefined] as const) expect(offersMoveToInbox(use)).toBe(false)
  })
})
