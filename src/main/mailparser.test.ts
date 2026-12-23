import { simpleParser } from 'mailparser'
import { describe, expect, it } from 'vitest'

// Mail is attacker-controlled. The HTML parser stack (htmlparser2 > domutils) once burned CPU
// or overflowed the stack on deeply nested markup, so keep hostile HTML parsing bounded.
describe('mailparser with hostile HTML', () => {
  const mail = (html: string): string =>
    ['From: a@example.com', 'To: b@example.com', 'Subject: x', 'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', '', html].join('\r\n')

  it('parses ordinary HTML into text', async () => {
    const parsed = await simpleParser(mail('<p>Hello <b>world</b></p>'))
    expect(parsed.html).toContain('Hello')
    expect(parsed.text).toContain('Hello world')
  })

  it('survives deeply nested HTML quickly', async () => {
    const depth = 20000
    const html = '<div>'.repeat(depth) + 'deep' + '</div>'.repeat(depth)
    const started = Date.now()
    const parsed = await simpleParser(mail(html))
    expect(typeof parsed.text === 'string' || parsed.text === undefined).toBe(true)
    expect(Date.now() - started).toBeLessThan(5000)
  })
})
