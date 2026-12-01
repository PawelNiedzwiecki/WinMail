import { describe, expect, it } from 'vitest'
import { readMailto } from './mailto'

describe('reading a mailto: link', () => {
  it('takes the address before the question mark', () => {
    expect(readMailto('mailto:ann@example.com')).toEqual({ to: 'ann@example.com', cc: '', bcc: '', subject: '', body: '' })
  })

  it('reads several addresses and the to, cc and bcc fields', () => {
    expect(readMailto('mailto:a@x.example,b@x.example?to=c@x.example&CC=d@x.example,%20e@x.example&bcc=f@x.example')).toEqual({
      to: 'a@x.example, b@x.example, c@x.example',
      cc: 'd@x.example, e@x.example',
      bcc: 'f@x.example',
      subject: '',
      body: ''
    })
  })

  it('decodes the subject and body, keeping a plus as a plus', () => {
    const m = readMailto('MAILTO:ann@example.com?subject=Hello%20there%20%26%20more&body=Line%201%0D%0ALine+2')
    expect(m?.subject).toBe('Hello there & more')
    expect(m?.body).toBe('Line 1\nLine+2')
  })

  it('decodes an encoded address', () => {
    expect(readMailto('mailto:ann%40example.com')?.to).toBe('ann@example.com')
  })

  it('allows a link with no address', () => {
    expect(readMailto('mailto:?subject=Hi')).toEqual({ to: '', cc: '', bcc: '', subject: 'Hi', body: '' })
  })

  it('keeps a subject on one line and ignores other headers', () => {
    const m = readMailto('mailto:a@x.example?subject=One%0ATwo&in-reply-to=%3Cx%40y%3E&attach=C:%5Cfile')
    expect(m).toEqual({ to: 'a@x.example', cc: '', bcc: '', subject: 'One Two', body: '' })
  })

  it('keeps a broken escape as written and drops the fragment', () => {
    expect(readMailto('mailto:a@x.example?subject=100%25%zz#frag')?.subject).toBe('100%25%zz')
    expect(readMailto('mailto:a@x.example#frag')?.to).toBe('a@x.example')
  })

  it('is null for other links', () => {
    expect(readMailto('https://example.com')).toBeNull()
    expect(readMailto('')).toBeNull()
  })
})
