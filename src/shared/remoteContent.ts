/**
 * Senders and domains whose remote content always loads (Settings > General > Privacy). An entry is an address
 * ("news@shop.example") or a domain ("shop.example"); a domain covers its subdomains too. The Tracker shield still
 * runs first, so known tracking pixels are stripped whatever this says.
 */

/** Free mail providers: allowing the whole domain would allow everyone, so only the address is offered. */
const SHARED_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'gmx.net',
  'gmx.de',
  'web.de',
  'mail.com',
  'yandex.com',
  'wp.pl',
  'o2.pl',
  'onet.pl',
  'interia.pl'
])

export const normaliseEntry = (s: string): string => s.trim().toLowerCase().replace(/^@/, '').replace(/\.$/, '')

/** The domain of an address, lowercased; '' when there is none. */
export function domainOf(email: string): string {
  const at = email.lastIndexOf('@')
  return at < 0 ? '' : normaliseEntry(email.slice(at + 1))
}

/** Whether the domain can be offered as an entry of its own (it is not a shared free mail domain). */
export function domainAllowable(email: string): boolean {
  const d = domainOf(email)
  return d.includes('.') && !SHARED_DOMAINS.has(d)
}

/** The entry in `list` that lets this sender's remote content load, or null. */
export function remoteAllowedBy(email: string, list: readonly string[]): string | null {
  const addr = normaliseEntry(email)
  if (!addr.includes('@')) return null
  const d = domainOf(addr)
  for (const raw of list) {
    const e = normaliseEntry(raw)
    if (!e) continue
    if (e.includes('@') ? e === addr : d === e || d.endsWith(`.${e}`)) return raw
  }
  return null
}

/** The list with `entry` added first; an entry already there moves to the front. */
export function addRemoteAllowed(list: readonly string[], entry: string): string[] {
  const e = normaliseEntry(entry)
  if (!e) return [...list]
  return [e, ...list.filter((x) => normaliseEntry(x) !== e)]
}

/** A saved list made safe: strings only, normalised, no repeats, no empty or malformed entries. */
export function normaliseRemoteAllowed(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const v of list) {
    if (typeof v !== 'string') continue
    const e = normaliseEntry(v)
    const domain = e.includes('@') ? domainOf(e) : e
    if (!domain.includes('.') || /\s/.test(e) || e.split('@').length > 2 || out.includes(e)) continue
    out.push(e)
  }
  return out
}
