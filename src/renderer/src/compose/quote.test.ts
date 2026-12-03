// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { Address, MessageDetail, MessageSummary } from '@shared/types'
import { forwardBlock, isForwardBlock, replyQuote, replyRecipients, splitDraft, subjectFor } from './quote'

const a = (email: string, name = ''): Address => ({ name, email })
const me = a('me@x.com')
const anna = a('anna@x.com', 'Anna')
const bob = a('bob@x.com')
const cara = a('cara@x.com')
const own = new Set([me.email])

const summary = (over: Partial<MessageSummary> = {}) =>
  ({ from: anna, to: [me], subject: 'Lunch', preview: 'Preview', date: '2026-12-02T10:00:00.000Z', ...over }) as MessageSummary
const detail = (over: Partial<MessageDetail> = {}) =>
  ({ ...summary(), cc: [], replyTo: [], html: null, text: 'Body', ...over }) as MessageDetail

const parse = (html: string) => {
  const box = document.createElement('div')
  box.innerHTML = html
  return box
}
const emails = (r: ReturnType<typeof replyRecipients>) => ({
  to: r.to.map((c) => c.email),
  cc: r.cc.map((c) => c.email)
})

describe('subjectFor', () => {
  it('replaces earlier prefixes instead of stacking them', () => {
    expect(subjectFor('reply', 'Fwd: Re: Lunch')).toBe('Re: Lunch')
    expect(subjectFor('forward', 'Odp: Lunch')).toBe('Fwd: Lunch')
    expect(subjectFor('all', '(No Subject)')).toBe('Re: ')
  })
})

describe('replyRecipients', () => {
  it('replies to Reply-To when set, otherwise From', () => {
    expect(emails(replyRecipients('reply', summary(), detail(), own))).toEqual({ to: ['anna@x.com'], cc: [] })
    const list = detail({ replyTo: [a('list@x.com')] })
    expect(emails(replyRecipients('reply', summary(), list, own))).toEqual({ to: ['list@x.com'], cc: [] })
  })

  it('adds the others on reply all, without you, repeats or the To address', () => {
    const d = detail({ to: [me, bob, a('ANNA@x.com')], cc: [cara, a('BOB@x.com')] })
    expect(emails(replyRecipients('all', summary(), d, own))).toEqual({ to: ['anna@x.com'], cc: ['bob@x.com', 'cara@x.com'] })
  })

  it('answers your own message to its recipients', () => {
    const s = summary({ from: me, to: [bob] })
    const d = detail({ from: me, to: [bob], cc: [cara, me], bcc: [a('secret@x.com')] })
    expect(emails(replyRecipients('reply', s, d, own))).toEqual({ to: ['bob@x.com'], cc: [] })
    expect(emails(replyRecipients('all', s, d, own))).toEqual({ to: ['bob@x.com'], cc: ['cara@x.com'] })
  })

  it('works from the summary before the message has loaded', () => {
    expect(emails(replyRecipients('all', summary({ to: [me, bob] }), null, own))).toEqual({ to: ['anna@x.com'], cc: ['bob@x.com'] })
  })
})

describe('replyQuote', () => {
  const quoted = (html: string) => parse(html).querySelector('blockquote.gmail_quote')!.innerHTML

  it('attributes and quotes the text, escaped', () => {
    const html = replyQuote(summary(), detail({ text: 'a <b>' }), false)
    expect(parse(html).querySelector('.gmail_attr')!.textContent).toMatch(/^On 2 Dec 2026.*Anna <anna@x\.com> wrote:$/)
    expect(quoted(html)).toBe('<div>a &lt;b&gt;</div>')
  })

  it('falls back to the preview before the message has loaded', () => {
    expect(quoted(replyQuote(summary(), null, false))).toBe('<div>Preview</div>')
  })

  it('quotes only the selection', () => {
    expect(quoted(replyQuote(summary(), detail(), false, { text: 'part' }))).toBe('<div>part</div>')
    expect(quoted(replyQuote(summary(), detail(), false, { html: '<b>part</b>', text: 'part' }))).toBe('<b>part</b>')
  })

  it('parks remote images unless they were allowed', () => {
    const d = detail({ html: '<img src="https://x.com/a.png" width="100" height="100">' })
    const parked = parse(replyQuote(summary(), d, false)).querySelector('img')!
    expect(parked.hasAttribute('src')).toBe(false)
    expect(parked.getAttribute('data-winmail-src')).toBe('https://x.com/a.png')
    expect(parse(replyQuote(summary(), d, true)).querySelector('img')!.getAttribute('src')).toBe('https://x.com/a.png')
  })

  it('does not send a tracking pixel on', () => {
    const d = detail({ html: '<p>Hi</p><img src="https://x.com/o.gif" width="1" height="1">' })
    expect(quoted(replyQuote(summary(), d, true))).toBe('<p>Hi</p>')
  })
})

describe('forwardBlock', () => {
  const block = (d: MessageDetail) => parse(forwardBlock(summary(), d, false)).firstElementChild!

  it('lists the headers above the message', () => {
    const el = block(detail({ to: [me, bob], cc: [cara] }))
    expect(isForwardBlock(el)).toBe(true)
    const head = el.querySelector('.gmail_attr')!.textContent
    expect(head).toContain('From: Anna <anna@x.com>')
    expect(head).toContain('Subject: Lunch')
    expect(head).toContain('To: me@x.com, bob@x.com')
    expect(head).toContain('Cc: cara@x.com')
    expect(el.lastElementChild!.textContent).toBe('Body')
  })

  it('leaves out an empty Cc, and a reply quote is not a forward', () => {
    expect(block(detail()).textContent).not.toContain('Cc:')
    expect(isForwardBlock(parse(replyQuote(summary(), detail(), false)).firstElementChild!)).toBe(false)
  })
})

describe('splitDraft', () => {
  const quote = replyQuote(summary(), detail(), false)

  it('takes off the wrapper and folds away a reply quote at the end, past empty lines', () => {
    const draft = `<div class="winmail-body"><div>Hi</div>${quote}<div><br></div></div>`
    const split = splitDraft(draft)
    expect(split.body).toBe('<div>Hi</div><div><br></div>')
    expect(split.quote).toBe(parse(quote).innerHTML)
  })

  it('keeps a quote with text below it in the body', () => {
    const html = `${quote}<div>below</div>`
    expect(splitDraft(html)).toEqual({ body: parse(html).innerHTML, quote: null })
  })

  it('keeps a forwarded message in the body', () => {
    expect(splitDraft(forwardBlock(summary(), detail(), false)).quote).toBeNull()
  })

  it('leaves an empty line to type on when only the quote is left', () => {
    expect(splitDraft(quote).body).toBe('<div><br></div>')
    expect(splitDraft('')).toEqual({ body: '<div><br></div>', quote: null })
  })
})
