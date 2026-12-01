/**
 * The text of the link under the pointer, so the link pill can tell when it names another domain than the one the
 * link opens. Chromium's `update-target-url` says where a hovered link goes, but not what it reads.
 */

let hovered: { href: string; text: string } | null = null

/** Same address, written the way the URL parser writes it. */
const same = (a: string, b: string) => {
  try {
    return new URL(a).href === new URL(b).href
  } catch {
    return a === b
  }
}

/** Follows the pointer over links in `doc` (the app's page or a message frame); returns the stop function. */
export function trackLinks(doc: Document): () => void {
  const over = (e: Event) => {
    const t = e.target as Element | null
    const a = t && typeof t.closest === 'function' ? (t.closest('a[href]') as HTMLAnchorElement | null) : null
    hovered = a ? { href: a.href, text: a.textContent ?? '' } : null
  }
  doc.addEventListener('mouseover', over)
  return () => doc.removeEventListener('mouseover', over)
}

/** The text of the hovered link when it is the one that goes to `url`; null when that's not known. */
export function hoveredText(url: string): string | null {
  return hovered && same(hovered.href, url) ? hovered.text : null
}
