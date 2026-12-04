// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { restoreRemoteImages } from './sanitize'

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
