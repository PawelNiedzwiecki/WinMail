import { describe, expect, it } from 'vitest'
import { frameMayLoad, hostInText, linkMismatch, pastedUrl, splitUrl } from './links'

describe('splitting a link address around its host', () => {
  it('splits a web address', () => {
    expect(splitUrl('https://www.paypal.com/signin?x=1#top')).toEqual({
      before: 'https://',
      host: 'www.paypal.com',
      after: '/signin?x=1#top'
    })
  })

  it('shows the user name part, which can make an address look like another', () => {
    expect(splitUrl('https://paypal.com@evil.example/')).toEqual({ before: 'https://paypal.com@', host: 'evil.example', after: '' })
  })

  it('shows an international host as the parser reads it', () => {
    expect(splitUrl('https://pаypal.com/').host).toBe('xn--pypal-4ve.com')
  })

  it('keeps other links whole', () => {
    expect(splitUrl('mailto:ann@example.com')).toEqual({ before: 'mailto:ann@example.com', host: '', after: '' })
    expect(splitUrl('not a url')).toEqual({ before: 'not a url', host: '', after: '' })
  })

  it('shortens a long path', () => {
    const parts = splitUrl(`https://example.com/${'a'.repeat(500)}`)
    expect(parts.after.length).toBe(160)
    expect(parts.after.endsWith('…')).toBe(true)
  })
})

describe('link text that reads as an address', () => {
  it('finds the host', () => {
    expect(hostInText('paypal.com')).toBe('paypal.com')
    expect(hostInText(' https://www.PayPal.com/login ')).toBe('www.paypal.com')
    expect(hostInText('example.co.uk.')).toBe('example.co.uk')
  })

  it('ignores ordinary text and email addresses', () => {
    expect(hostInText('Click here')).toBeNull()
    expect(hostInText('Sign in to PayPal.com now')).toBeNull()
    expect(hostInText('ann@example.com')).toBeNull()
    expect(hostInText('v1.2')).toBeNull()
  })
})

describe('link text naming another domain', () => {
  it('warns when the text shows one domain and the link opens another', () => {
    expect(linkMismatch('paypal.com', 'https://evil.example/login')).toEqual({ shown: 'paypal.com', real: 'evil.example' })
    expect(linkMismatch('www.paypal.com', 'https://paypal.com.evil.example/')).toEqual({
      shown: 'paypal.com',
      real: 'paypal.com.evil.example'
    })
  })

  it('catches a look-alike international domain', () => {
    expect(linkMismatch('paypal.com', 'https://pаypal.com/')).toEqual({ shown: 'paypal.com', real: 'xn--pypal-4ve.com' })
  })

  it('does not warn for the same site or a subdomain of it', () => {
    expect(linkMismatch('paypal.com', 'https://www.paypal.com/x')).toBeNull()
    expect(linkMismatch('https://www.example.com', 'https://example.com/')).toBeNull()
    expect(linkMismatch('example.com', 'https://news.example.com/a')).toBeNull()
  })

  it('does not warn for text that is not an address, or links that are not web links', () => {
    expect(linkMismatch('Read more', 'https://evil.example/')).toBeNull()
    expect(linkMismatch('paypal.com', 'mailto:ann@evil.example')).toBeNull()
    expect(linkMismatch('paypal.com', 'not a url')).toBeNull()
  })
})

describe('pastedUrl', () => {
  it('accepts one web or mail address', () => {
    expect(pastedUrl(' https://example.com/a?b=1 \n')).toBe('https://example.com/a?b=1')
    expect(pastedUrl('http://localhost:3000')).toBe('http://localhost:3000')
    expect(pastedUrl('mailto:anna@example.com')).toBe('mailto:anna@example.com')
  })

  it('refuses text, other schemes and several words', () => {
    expect(pastedUrl('example.com')).toBeNull()
    expect(pastedUrl('see https://example.com')).toBeNull()
    expect(pastedUrl('https://a.com https://b.com')).toBeNull()
    expect(pastedUrl('javascript:alert(1)')).toBeNull()
    expect(pastedUrl('https://')).toBeNull()
    expect(pastedUrl('')).toBeNull()
  })
})

describe('what the message frame may load', () => {
  it('allows the message document itself', () => {
    expect(frameMayLoad('about:srcdoc')).toBe(true)
    expect(frameMayLoad('about:blank')).toBe(true)
  })

  it('refuses a page a link would load inside WinMail', () => {
    expect(frameMayLoad('https://evil.example/login')).toBe(false)
    expect(frameMayLoad('http://127.0.0.1:8080/')).toBe(false)
    expect(frameMayLoad('mailto:a@example.com')).toBe(false)
    expect(frameMayLoad('data:text/html,<h1>hi</h1>')).toBe(false)
    expect(frameMayLoad('file:///C:/Windows/win.ini')).toBe(false)
    expect(frameMayLoad('about:srcdoc#x')).toBe(false)
    expect(frameMayLoad('javascript:alert(1)')).toBe(false)
  })
})
