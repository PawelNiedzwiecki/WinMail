import { describe, expect, it } from 'vitest'
import { addRemoteAllowed, domainAllowable, domainOf, normaliseRemoteAllowed, remoteAllowedBy } from './remoteContent'

describe('remoteAllowedBy', () => {
  const list = ['news@shop.example', 'brand.example']
  it('matches an address exactly, ignoring case', () => {
    expect(remoteAllowedBy('News@Shop.Example', list)).toBe('news@shop.example')
    expect(remoteAllowedBy('other@shop.example', list)).toBeNull()
  })
  it('matches a domain and its subdomains, not look-alikes', () => {
    expect(remoteAllowedBy('hello@brand.example', list)).toBe('brand.example')
    expect(remoteAllowedBy('hello@mail.brand.example', list)).toBe('brand.example')
    expect(remoteAllowedBy('hello@notbrand.example', list)).toBeNull()
    expect(remoteAllowedBy('hello@brand.example.evil', list)).toBeNull()
  })
  it('allows nothing without an address', () => {
    expect(remoteAllowedBy('', list)).toBeNull()
    expect(remoteAllowedBy('brand.example', list)).toBeNull()
  })
})

describe('domainAllowable', () => {
  it('offers company domains, not shared free mail ones', () => {
    expect(domainAllowable('a@brand.example')).toBe(true)
    expect(domainAllowable('a@Gmail.com')).toBe(false)
    expect(domainAllowable('a@localhost')).toBe(false)
    expect(domainOf('a@Brand.Example')).toBe('brand.example')
  })
})

describe('addRemoteAllowed and normaliseRemoteAllowed', () => {
  it('adds newest first without repeats', () => {
    expect(addRemoteAllowed(['a.example', 'b.example'], 'B.example')).toEqual(['b.example', 'a.example'])
    expect(addRemoteAllowed([], '@c.example')).toEqual(['c.example'])
  })
  it('cleans a saved list', () => {
    expect(normaliseRemoteAllowed(['A@B.example', 'a@b.example', 'nodot', '', 3, 'x y.example', 'a@b@c.example', 'ok.example'])).toEqual([
      'a@b.example',
      'ok.example'
    ])
    expect(normaliseRemoteAllowed('x')).toEqual([])
  })
})
