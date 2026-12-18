// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { MAIL_FONT_SIZE, QUOTE_STYLE, htmlToPlain, isIndent, toOutgoing } from './outgoing'

const parse = (html: string) => {
  const box = document.createElement('div')
  box.innerHTML = html
  return box
}
/** The sent HTML without the wrapper around it. */
const sent = (body: string, quote: string | null = null) =>
  parse(toOutgoing(body, quote).html).querySelector('div.winmail-body')!

describe('toOutgoing HTML', () => {
  it('wraps the message in the mail font and appends the folded quote', () => {
    const body = sent('<div>Hi</div>', '<div class="gmail_quote">Old</div>')
    expect(body.getAttribute('style')).toContain(`font-size:${MAIL_FONT_SIZE}`)
    expect(body.innerHTML).toBe('<div>Hi</div><div class="gmail_quote">Old</div>')
  })

  it('drops the theme’s colours and fonts, written as rgb or hex, and keeps the writer’s', () => {
    const body = sent(
      '<div style="color: #f5f5f7; background-color: rgb(30, 30, 30); font-size: 14px">a</div>' +
        '<div style="color: rgb(255, 0, 0); font-size: 18px">b</div>'
    )
    const [theme, own] = Array.from(body.children)
    expect(theme!.hasAttribute('style')).toBe(false)
    expect(own!.getAttribute('style')).toMatch(/color: rgb\(255, 0, 0\).*font-size: 18px/)
  })

  it('unwraps spans left with nothing to say', () => {
    expect(sent('<div><span style="color: rgb(29, 29, 31)">Hi</span></div>').innerHTML).toBe('<div>Hi</div>')
  })

  it('gives an unstyled blockquote Gmail’s quote style', () => {
    expect(sent('<blockquote>x</blockquote>').querySelector('blockquote')!.getAttribute('style')).toBe(QUOTE_STYLE.replaceAll(';', '; '))
  })

  it('puts parked remote images back and removes scripts', () => {
    const body = sent('<img data-winmail-src="https://x.com/a.png"><script>alert(1)</script>')
    expect(body.innerHTML).toBe('<img src="https://x.com/a.png">')
  })

  it('never gives an image its remote address in the app’s own document, where it would load', () => {
    const live: string[] = []
    const set = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name, value) {
      if (name === 'src' && this.ownerDocument === document) live.push(value)
      const attr = this.ownerDocument.createAttribute(name)
      attr.value = value
      this.setAttributeNode(attr)
    })
    const { html } = toOutgoing('<div>Hi</div>', '<blockquote><img data-winmail-src="https://x.com/pixel.gif"></blockquote>')
    set.mockRestore()
    expect(html).toContain('src="https://x.com/pixel.gif"')
    expect(live).toEqual([])
  })
})

describe('plain text', () => {
  it('writes one line per div, with empty lines kept', () => {
    expect(htmlToPlain('<div>Hi Anna,</div><div><br></div><div>See you.</div>')).toBe('Hi Anna,\n\nSee you.')
  })

  it('prefixes quotes with "> ", nested ones twice', () => {
    expect(htmlToPlain('<blockquote><div>a</div><blockquote><div>b</div></blockquote></blockquote>')).toBe('> a\n> > b')
  })

  it('indents Chromium’s 40px blockquotes instead of quoting them', () => {
    const html = '<blockquote style="margin: 0 0 0 40px"><div>in</div></blockquote>'
    expect(isIndent(parse(html).firstElementChild!)).toBe(true)
    expect(htmlToPlain(`<div>out</div>${html}`)).toBe('out\n    in')
  })

  it('marks list items, numbering from start and aligning wrapped lines', () => {
    expect(htmlToPlain('<ul><li>a</li><li>b<br>more</li></ul>')).toBe('• a\n• b\n  more')
    expect(htmlToPlain('<ol start="3"><li>c</li><li>d</li></ol>')).toBe('3. c\n4. d')
  })

  it('shows a link’s address only when its text differs', () => {
    expect(htmlToPlain('<a href="https://x.com/p">the page</a>')).toBe('the page <https://x.com/p>')
    expect(htmlToPlain('<a href="https://x.com/p">https://x.com/p</a>')).toBe('https://x.com/p')
    expect(htmlToPlain('<a href="mailto:a@x.com">a@x.com</a>')).toBe('a@x.com')
  })

  it('writes image alt text and table cells', () => {
    expect(htmlToPlain('<img alt="logo" src="https://x.com/a.png">')).toBe('[logo]')
    expect(htmlToPlain('<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>')).toBe('a | b')
  })

  it('puts an empty line before a quoted message', () => {
    expect(toOutgoing('<div>Yes.</div>', '<div class="gmail_quote"><div>On Monday</div></div>').text).toBe(
      'Yes.\n\nOn Monday'
    )
  })
})
