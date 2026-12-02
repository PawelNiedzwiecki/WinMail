/** Text selected in a message's body when Reply was pressed, for quoting only that part. */
export interface QuoteSelection {
  /** The selected markup of an HTML body, still to be cleaned; absent for a plain-text body. */
  html?: string
  text: string
}

/**
 * What is selected in the body of the message shown with `key` (reading pane or message window), or null when
 * nothing is. An HTML body lives in its own frame, which keeps its selection when a toolbar button is clicked.
 */
export function selectedInMessage(key: string): QuoteSelection | null {
  const host = Array.from(document.querySelectorAll<HTMLElement>('[data-quote-key]')).find((el) => el.dataset.quoteKey === key)
  if (!host) return null
  const frame = host.querySelector('iframe')
  const doc = frame ? frame.contentDocument : document
  const sel = doc?.getSelection()
  if (!doc || !sel || sel.isCollapsed || !sel.rangeCount) return null
  const text = sel.toString()
  if (!text.trim()) return null
  const range = sel.getRangeAt(0)
  if (!frame) return host.contains(range.commonAncestorContainer) ? { text } : null
  const box = doc.createElement('div')
  for (let i = 0; i < sel.rangeCount; i++) box.appendChild(sel.getRangeAt(i).cloneContents())
  return { html: box.innerHTML, text }
}
