import { TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { linkMismatch, splitUrl } from '@shared/links'
import { api } from '../api'
import { hoveredText, trackLinks } from '../linkHover'

/**
 * Where the hovered link really goes, at the bottom left as in a browser: the domain in bold, and a warning when the
 * link's text reads as an address on another domain. Driven by the window's `update-target-url`, so it covers links
 * inside the sandboxed message frame too.
 */
export function LinkPill() {
  const [url, setUrl] = useState('')
  useEffect(() => trackLinks(document), [])
  useEffect(() => api.onLinkHover(setUrl), [])
  if (!url) return null

  const { before, host, after } = splitUrl(url)
  const text = hoveredText(url)
  const mismatch = text === null ? null : linkMismatch(text, url)
  return (
    <div className={`link-pill${mismatch ? ' warn' : ''}`} aria-hidden="true">
      {mismatch && (
        <span className="link-pill-warn">
          <TriangleAlert size={12} />
          Says {mismatch.shown}, goes to {mismatch.real}
        </span>
      )}
      <span className="link-pill-url">
        {before}
        {host && <b>{host}</b>}
        {after}
      </span>
    </div>
  )
}
