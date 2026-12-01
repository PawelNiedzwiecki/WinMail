/** A mailto: link (RFC 6068) as the fields of a new message. Addresses are comma-separated, as Compose reads them. */
export interface MailtoFields {
  to: string
  cc: string
  bcc: string
  subject: string
  body: string
}

/** Longer links are cut short, so a hostile message can't hand Compose megabytes of text. */
const MAX_LINK = 64 * 1024

/** Percent-decoding; `+` stays a plus (RFC 6068), and a broken escape is kept as written. */
function decode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

const joinAddresses = (list: string[]) =>
  list
    .flatMap((s) => s.split(','))
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ')

/**
 * Reads a mailto: link: the addresses before `?`, plus `to`, `cc`, `bcc`, `subject` and `body` fields (names in any
 * case). Other fields (In-Reply-To, attachments and the like) are ignored, so a link can only fill in what the user
 * sees. Line breaks in the body become `\n`. Null when it isn't a mailto: link.
 */
export function readMailto(link: string): MailtoFields | null {
  const url = link.trim().slice(0, MAX_LINK)
  if (!/^mailto:/i.test(url)) return null
  const rest = url.slice(7).split('#')[0]!
  const q = rest.indexOf('?')
  const to = [decode(q < 0 ? rest : rest.slice(0, q))]
  const cc: string[] = []
  const bcc: string[] = []
  let subject = ''
  let body = ''
  if (q >= 0) {
    for (const pair of rest.slice(q + 1).split('&')) {
      const eq = pair.indexOf('=')
      if (eq < 0) continue
      const name = decode(pair.slice(0, eq)).toLowerCase()
      const value = decode(pair.slice(eq + 1))
      if (name === 'to') to.push(value)
      else if (name === 'cc') cc.push(value)
      else if (name === 'bcc') bcc.push(value)
      else if (name === 'subject' && !subject) subject = value.replace(/[\r\n]+/g, ' ').trim()
      else if (name === 'body' && !body) body = value.replace(/\r\n?/g, '\n')
    }
  }
  return { to: joinAddresses(to), cc: joinAddresses(cc), bcc: joinAddresses(bcc), subject, body }
}
