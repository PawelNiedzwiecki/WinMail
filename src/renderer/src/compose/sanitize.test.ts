// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { inertBox, restoreRemoteImages, sanitizeHtml } from './sanitize'

const box = (html: string) => {
  const root = document.createElement('div')
  root.innerHTML = html
  return root
}

describe('restoreRemoteImages', () => {
  it('puts a parked http(s) address back on the image', () => {
    const root = box('<img data-winmail-src="https://x.com/a.png">')
    restoreRemoteImages(root)
    expect(root.innerHTML).toBe('<img src="https://x.com/a.png">')
  })

  it('drops a parked address that is not http(s)', () => {
    const root = box('<img data-winmail-src="javascript:alert(1)"><img data-winmail-src=" data:text/html,x">')
    restoreRemoteImages(root)
    expect(root.innerHTML).toBe('<img><img>')
  })
})

describe('remote images of quoted mail', () => {
  it('are handled in a document that loads nothing', () => {
    expect(inertBox().ownerDocument).not.toBe(document)
    expect(inertBox().ownerDocument.defaultView).toBeNull()
  })

  it('are parked when a draft is reopened, and the writer’s own are not', () => {
    const html = sanitizeHtml(
      '<img src="https://me.example/own.png"><div class="gmail_quote"><img src="https://x.com/a.png"></div>' +
        '<blockquote type="cite"><img src="https://x.com/b.png"></blockquote>',
      { blockRemote: 'quoted' }
    )
    expect(html).toContain('<img src="https://me.example/own.png">')
    expect(html).toContain('<img data-winmail-src="https://x.com/a.png">')
    expect(html).toContain('<img data-winmail-src="https://x.com/b.png">')
  })
})
