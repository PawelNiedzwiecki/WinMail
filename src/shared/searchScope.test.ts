import { describe, expect, it } from 'vitest'
import { allMailFolders } from './searchScope'
import type { MailboxInfo, SpecialUse } from './types'

const box = (path: string, specialUse: SpecialUse | null = null): MailboxInfo => ({ path, name: path, specialUse, unseen: 0, depth: 0 })

const gmail = [box('INBOX', 'inbox'), box('Sent', 'sent'), box('All', 'all'), box('Bin', 'trash'), box('Work')]
const imap = [box('INBOX', 'inbox'), box('Sent', 'sent'), box('Archive', 'archive'), box('Receipts'), box('Bin', 'trash')]

describe('allMailFolders', () => {
  it('asks All Mail alone where there is one', () => {
    expect(allMailFolders(gmail, 'INBOX')).toEqual(['All'])
    expect(allMailFolders(gmail, 'Work')).toEqual(['All'])
  })

  it('keeps the Bin in when searching started there, since All Mail leaves it out', () => {
    expect(allMailFolders(gmail, 'Bin')).toEqual(['All', 'Bin'])
  })

  it('asks Inbox, Archive and Sent elsewhere', () => {
    expect(allMailFolders(imap)).toEqual(['INBOX', 'Archive', 'Sent'])
    expect(allMailFolders(imap, 'Archive')).toEqual(['INBOX', 'Archive', 'Sent'])
    expect(allMailFolders(imap, 'Receipts')).toEqual(['INBOX', 'Archive', 'Sent', 'Receipts'])
  })

  it('falls back to the Inbox while the folders are unknown', () => {
    expect(allMailFolders(undefined)).toEqual(['INBOX'])
  })
})
