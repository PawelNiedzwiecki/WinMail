/**
 * Where a link really goes, for the pill shown while hovering one (a phishing aid): the address split so its
 * domain can stand out, and a check for link text that names one web address while the link opens another.
 */

/** A link address in three parts, so the host can be shown in bold. `host` is empty when there is none. */
export interface UrlParts {
  before: string
  host: string
  after: string
}

/** Very long addresses are cut in the middle of the path; the host always shows. */
const MAX_AFTER = 160
const MAX_USER = 40

/** Splits a link address around its host. The host is shown as the URL parser reads it (an IDN as `xn--`). */
export function splitUrl(url: string): UrlParts {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { before: url, host: '', after: '' }
  }
  if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname) {
    return { before: url, host: '', after: '' }
  }
  // A user name can be written to look like a host ("https://paypal.com@evil.example"): shown, but kept short.
  const user = parsed.username.length > MAX_USER ? `${parsed.username.slice(0, MAX_USER - 1)}…` : parsed.username
  const auth = user ? `${user}${parsed.password ? ':…' : ''}@` : ''
  const port = parsed.port ? `:${parsed.port}` : ''
  let after = `${port}${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}${parsed.hash}`
  if (after.length > MAX_AFTER) after = `${after.slice(0, MAX_AFTER - 1)}…`
  return { before: `${parsed.protocol}//${auth}`, host: parsed.hostname, after }
}

/** Text that reads as a single web address: `paypal.com`, `www.paypal.com/login`, `https://paypal.com`. */
const ADDRESS_TEXT = /^(?:https?:\/\/)?(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}]{2,}(?::\d+)?(?:[/?#]\S*)?$/iu

/** The host the text names, if it reads as a web address; normalised the way the URL parser does it. */
export function hostInText(text: string): string | null {
  const t = text.trim().replace(/[.,;:!?)]+$/, '')
  if (!t || t.length > 2048 || /\s|@/.test(t) || !ADDRESS_TEXT.test(t)) return null
  try {
    return new URL(/^https?:\/\//i.test(t) ? t : `http://${t}`).hostname || null
  } catch {
    return null
  }
}

const bare = (host: string) => host.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')

/** The same site: one host is the other or a subdomain of it (`paypal.com` and `www.paypal.com`). */
function sameSite(a: string, b: string): boolean {
  const x = bare(a)
  const y = bare(b)
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`)
}

/**
 * When a link's text reads as a web address on another domain than the one the link opens, both hosts; otherwise null.
 * Only web links are checked. A link whose text is not an address ("Click here") is never flagged.
 */
export function linkMismatch(text: string, href: string): { shown: string; real: string } | null {
  const shown = hostInText(text)
  if (!shown) return null
  let real: string
  try {
    const u = new URL(href)
    if (!/^https?:$/.test(u.protocol)) return null
    real = u.hostname
  } catch {
    return null
  }
  if (!real || sameSite(shown, real)) return null
  return { shown: bare(shown), real: bare(real) }
}

/**
 * Whether a frame inside a window may load this address. The only frame WinMail has is the message frame, which
 * shows `srcdoc`; a link that would load anything else there (an SVG link ignores `<base target>`) goes to the
 * browser instead, so a sender's page never shows inside WinMail without the message's CSP.
 */
export function frameMayLoad(url: string): boolean {
  return /^about:(srcdoc|blank)$/i.test(url)
}

/** Pasted text that is one web or mail address and nothing else, so pasting it over a selection links it. */
export function pastedUrl(text: string): string | null {
  const v = text.trim()
  if (!v || /\s/.test(v)) return null
  return /^(https?:\/\/[^/?#\s]+|mailto:[^@\s]+@[^@\s]+)/i.test(v) ? v : null
}
