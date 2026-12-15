import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../shared/types'
import { fetchAddressBook } from './addressbook'
import type { Creds } from './mail'

afterEach(() => vi.unstubAllGlobals())

describe('CardDAV', () => {
  it('never sends the password over plain http, even when the server points there', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url)
      return new Response(
        '<d:multistatus xmlns:d="DAV:"><d:response><d:propstat><d:prop><d:current-user-principal>' +
          '<d:href>http://contacts.icloud.com/123/principal/</d:href>' +
          '</d:current-user-principal></d:prop></d:propstat></d:response></d:multistatus>',
        { status: 207 }
      )
    })
    const creds = { username: 'me@icloud.com', password: 'secret' } as Creds
    await expect(fetchAddressBook({ provider: 'icloud' } as Account, creds)).rejects.toThrow('insecure connection')
    expect(asked).toEqual(['https://contacts.icloud.com/'])
  })
})
