import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../shared/types'

let dir = ''
vi.mock('electron', () => ({ app: { getPath: () => dir } }))

const { Contacts } = await import('./contacts')
type Deps = ConstructorParameters<typeof Contacts>

const account = (id: string, email: string) => ({ id, email, name: id, enabled: false }) as Account
const accounts = [account('work', 'me@work.example'), account('home', 'me@home.example')]
const store = { listAccounts: () => accounts } as unknown as Deps[0]
const mail = {} as Deps[1]
const make = (emit = vi.fn()) => new Contacts(store, mail, emit)
const emails = (list: { email: string }[]) => list.map((c) => c.email)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'winmail-contacts-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('Contacts.hide', () => {
  it('leaves a hidden address out of that account only, and saves it', () => {
    const emit = vi.fn()
    const c = make(emit)
    c.recordSent('work', 'Jamie <jamie@example.com>, typo@exmaple.com')
    c.recordSent('home', 'typo@exmaple.com')
    c.hide('work', 'Typo@Exmaple.com')
    expect(emails(c.list('work'))).toEqual(['jamie@example.com'])
    expect(emails(c.list('home'))).toEqual(['typo@exmaple.com'])
    expect(emit).toHaveBeenCalledWith('work')
    // Kept across a restart.
    expect(emails(make().list('work'))).toEqual(['jamie@example.com'])
  })

  it('brings an address back when you send to it again', () => {
    const c = make()
    c.recordSent('work', 'old@example.com')
    c.hide('work', 'old@example.com')
    expect(c.list('work')).toEqual([])
    c.recordSent('work', undefined, 'Old <OLD@example.com>')
    expect(emails(c.list('work'))).toEqual(['old@example.com'])
  })
})

describe('Contacts.suggest', () => {
  it("offers the From account's contacts, then other accounts', then your own addresses", () => {
    const c = make()
    c.recordSent('work', 'Colleague <colleague@work.example>, me@home.example')
    c.recordSent('home', 'Friend <friend@example.com>')
    expect(c.suggest('home')).toEqual([
      { name: 'Friend', email: 'friend@example.com' },
      { name: 'Colleague', email: 'colleague@work.example' },
      { name: 'work', email: 'me@work.example', own: true },
      { name: 'home', email: 'me@home.example', own: true }
    ])
    c.hide('home', 'colleague@work.example')
    expect(emails(c.suggest('home'))).toEqual(['friend@example.com', 'me@work.example', 'me@home.example'])
    expect(emails(c.suggest('work'))).toContain('colleague@work.example')
  })
})

describe('Contacts.forget', () => {
  it('deletes a removed account’s contacts from disk and keeps the others', () => {
    const c = make()
    c.recordSent('work', 'jamie@example.com')
    c.recordSent('home', 'alex@example.com')
    c.forget('work')
    const saved = readFileSync(join(dir, 'contacts.json'), 'utf8')
    expect(saved).not.toContain('jamie@example.com')
    expect(saved).toContain('alex@example.com')
  })
})
